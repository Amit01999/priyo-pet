-- Use a PostgreSQL-compatible literal suffix comparison for unregistered CDN aliases.
CREATE OR REPLACE FUNCTION "priyopet_files".guard_public_image_reference() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE link text; asset "priyopet_files".assets%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(TG_ARGV[0]), 30906);
  IF TG_TABLE_NAME='product_images' THEN
    IF NEW.detached_at IS NOT NULL THEN RETURN NEW; END IF;
    link := NEW.url;
  ELSE
    link := NEW.image;
  END IF;
  IF link IS NULL OR link = '' THEN RETURN NEW; END IF;
  SELECT a.* INTO asset FROM "priyopet_files".assets a
    JOIN "priyopet_files".asset_delivery_urls u ON u.asset_id=a.id WHERE u.url=link;
  IF NOT FOUND AND link LIKE 'https://res.cloudinary.com/%/image/upload/%' THEN
    -- Ambiguous old CDN transformations can block a reference, never establish ownership.
    IF EXISTS (SELECT 1 FROM "priyopet_files".assets a JOIN "priyopet_files".asset_delivery_urls u ON u.asset_id=a.id
      WHERE split_part(u.url,'/',4)=split_part(link,'/',4) AND u.url LIKE 'https://res.cloudinary.com/%/image/upload/%'
        AND (a.visibility='private' OR a.state IN ('Queued','Removing','Failed','Uncertain','Removed'))
        AND (right(regexp_replace(split_part(link,'?',1),'\.[[:alnum:]]+$',''),length(a.provider_key)+1)='/'||a.provider_key
          OR position('%' in link)>0)) THEN
      RAISE EXCEPTION 'Asset association is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
    END IF;
    RETURN NEW;
  END IF;
  IF asset.id IS NULL THEN RETURN NEW; END IF;
  IF asset.visibility <> 'public' OR asset.purpose <> 'product' OR asset.state IN ('Queued','Removing','Failed','Uncertain','Removed') THEN
    RAISE EXCEPTION 'Asset association is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
  END IF;
  IF TG_TABLE_NAME='product_images' AND asset.state='Available' THEN
    IF asset.uploaded_by::text IS DISTINCT FROM nullif(current_setting('priyopet.asset_actor',true),'')
      AND NOT EXISTS (SELECT 1 FROM "priyopet_commerce".product_images p JOIN "priyopet_files".asset_delivery_urls u ON u.url=p.url
        WHERE u.asset_id=asset.id AND (p.detached_at IS NULL OR p.product_id=NEW.product_id))
      AND NOT EXISTS (SELECT 1 FROM "priyopet_sales".order_lines l JOIN "priyopet_files".asset_delivery_urls u ON u.url=l.image WHERE u.asset_id=asset.id) THEN
      RAISE EXCEPTION 'Asset is owned by a different staff draft' USING ERRCODE = '23514', CONSTRAINT = 'files_product_reference_guard';
    END IF;
    NEW.provider_public_id := asset.provider_key;
    NEW.registry_confirmed := true;
  END IF;
  RETURN NEW;
END;
$$;

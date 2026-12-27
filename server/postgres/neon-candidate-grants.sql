-- The candidate can read public catalogue data and the readiness prerequisites.
-- Apply after migrations using the production schema owner.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'priyopet_production' OR current_user <> 'priyopet_release_migrator'
     OR (SELECT count(*) FROM priyopet_environment.release_identity) <> 1
     OR NOT EXISTS (SELECT 1 FROM priyopet_environment.release_identity WHERE profile = 'production')
  THEN
    RAISE EXCEPTION 'Unexpected production candidate grant target';
  END IF;
END
$guard$;
GRANT USAGE ON SCHEMA priyopet_commerce, priyopet_campaign, priyopet_sales,
  priyopet_identity, priyopet_files, priyopet_workspace TO priyopet_release_candidate;
GRANT SELECT ON ALL TABLES IN SCHEMA priyopet_commerce, priyopet_campaign, priyopet_files TO priyopet_release_candidate;
GRANT SELECT (email) ON priyopet_identity.accounts TO priyopet_release_candidate;
GRANT SELECT ON priyopet_workspace.schema_versions TO priyopet_release_candidate;
GRANT SELECT (id, media_type, payload) ON priyopet_workspace.product_blobs TO priyopet_release_candidate;
COMMIT;

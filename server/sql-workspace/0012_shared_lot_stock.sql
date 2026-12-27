CREATE TABLE priyopet_workspace.stock_links (
 sku_id uuid PRIMARY KEY REFERENCES priyopet_commerce.skus(id),
 medicine_id uuid UNIQUE NOT NULL REFERENCES priyopet_workspace.medicines(id),
 approved_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 opening_units bigint NOT NULL CHECK(opening_units>=0), approved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE priyopet_workspace.backup_runs ADD COLUMN restored_at timestamptz;
CREATE TABLE priyopet_workspace.stock_link_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sku_id uuid NOT NULL REFERENCES priyopet_commerce.skus(id),
 medicine_id uuid NOT NULL REFERENCES priyopet_workspace.medicines(id),
 quantity bigint NOT NULL CHECK(quantity>=0), evidence text NOT NULL, proposed_by uuid NOT NULL REFERENCES priyopet_identity.accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(), decided_by uuid REFERENCES priyopet_identity.accounts(id), decided_at timestamptz,
 decision text CHECK(decision IN('linked','declined')),
 CHECK((decision IS NULL)=(decided_by IS NULL) AND (decision IS NULL)=(decided_at IS NULL) AND (decided_by IS NULL OR decided_by<>proposed_by))
);
CREATE TABLE priyopet_workspace.shop_lot_allocations (
 movement_id uuid NOT NULL REFERENCES priyopet_sales.inventory_movements(id), lot_id uuid NOT NULL REFERENCES priyopet_workspace.stock_lots(id),
 units integer NOT NULL CHECK(units>0), cost_minor bigint NOT NULL CHECK(cost_minor>=0), PRIMARY KEY(movement_id,lot_id)
);
CREATE TABLE priyopet_workspace.shop_return_holds (
 movement_id uuid PRIMARY KEY REFERENCES priyopet_sales.inventory_movements(id),
 sku_id uuid NOT NULL REFERENCES priyopet_commerce.skus(id), units bigint NOT NULL CHECK(units>0),
 exact_lot_evidence boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 decision text CHECK(decision IN('quarantine','supplier_return','discard')),
 reviewed_by uuid REFERENCES priyopet_identity.accounts(id), reviewed_at timestamptz, review_note text,
 CHECK((decision IS NULL)=(reviewed_by IS NULL) AND (decision IS NULL)=(reviewed_at IS NULL))
);

CREATE FUNCTION priyopet_workspace.project_shared_stock(selected uuid, request_actor uuid DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE linked uuid; product uuid; old_balance bigint; sellable bigint; next_revision bigint;
BEGIN
 SELECT m.medicine_id,s.product_id INTO linked,product FROM priyopet_workspace.stock_links m JOIN priyopet_commerce.skus s ON s.id=m.sku_id WHERE m.sku_id=selected;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM id FROM priyopet_commerce.products WHERE id=product FOR UPDATE;
 SELECT on_hand INTO STRICT old_balance FROM priyopet_commerce.stock_balances WHERE sku_id=selected FOR UPDATE;
 SELECT coalesce(sum(on_hand),0) INTO sellable FROM priyopet_workspace.stock_lots WHERE medicine_id=linked
   AND state='sellable' AND expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date;
 IF sellable<>old_balance THEN
   UPDATE priyopet_commerce.products SET inventory_revision=inventory_revision+1,updated_at=now() WHERE id=product RETURNING inventory_revision INTO next_revision;
   UPDATE priyopet_commerce.stock_balances SET on_hand=sellable,updated_at=now() WHERE sku_id=selected;
   INSERT INTO priyopet_sales.inventory_movements
    (sku_id,operation_key,kind,delta,before_qty,after_qty,inventory_revision,actor_id,reason,occurred_at)
    VALUES(selected,'lot-projection:'||gen_random_uuid(),'Adjustment',sellable-old_balance,old_balance,sellable,next_revision,request_actor,
      'Shared lot availability projection',now());
 END IF;
 RETURN sellable;
END $$;

CREATE FUNCTION priyopet_workspace.handle_shared_shop_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE linked uuid; remaining bigint; taken integer; lot record; previous_guard text; stock_actor uuid; source_proof bigint;
BEGIN
 SELECT medicine_id INTO linked FROM priyopet_workspace.stock_links WHERE sku_id=NEW.sku_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW.kind='Adjustment' AND NEW.operation_key LIKE 'lot-projection:%' THEN RETURN NEW; END IF;
 IF NEW.kind='Restoration' THEN
   SELECT coalesce(sum(a.units),0) INTO source_proof FROM priyopet_workspace.shop_lot_allocations a
     JOIN priyopet_sales.inventory_movements m ON m.id=a.movement_id
     WHERE m.line_id=NEW.line_id AND m.order_id=NEW.order_id AND m.kind='Deduction';
   INSERT INTO priyopet_workspace.shop_return_holds(movement_id,sku_id,units,exact_lot_evidence)
     VALUES(NEW.id,NEW.sku_id,NEW.delta,source_proof=NEW.delta);
   PERFORM priyopet_workspace.project_shared_stock(NEW.sku_id,NEW.actor_id);
   RETURN NEW;
 END IF;
 IF NOT (NEW.kind='Deduction' OR (NEW.kind='Adjustment' AND NEW.delta<0 AND NEW.operation_key LIKE 'clinic-invoice:%')) THEN
   RAISE EXCEPTION 'Shared stock must be adjusted through verified lots' USING ERRCODE='P2102';
 END IF;
 remaining:=-NEW.delta;
 stock_actor:=NEW.actor_id;
 IF stock_actor IS NULL THEN RAISE EXCEPTION 'Shared stock sale requires an actor' USING ERRCODE='P2102'; END IF;
 previous_guard:=current_setting('priyopet.workspace_stock_projection',true);
 PERFORM set_config('priyopet.workspace_stock_projection','defer',true);
 FOR lot IN SELECT id,on_hand,cost_minor FROM priyopet_workspace.stock_lots
    WHERE medicine_id=linked AND on_hand>0 AND state='sellable' AND expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date
    ORDER BY expires_on,id FOR UPDATE LOOP
   taken:=least(remaining,lot.on_hand);
   UPDATE priyopet_workspace.stock_lots SET on_hand=on_hand-taken WHERE id=lot.id;
   INSERT INTO priyopet_workspace.shop_lot_allocations(movement_id,lot_id,units,cost_minor) VALUES(NEW.id,lot.id,taken,lot.cost_minor);
   INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
     VALUES(lot.id,'shared:'||NEW.id||':'||lot.id,-taken,'sale',lot.cost_minor,stock_actor,'Shared SKU issue');
   remaining:=remaining-taken;
   EXIT WHEN remaining=0;
 END LOOP;
 PERFORM set_config('priyopet.workspace_stock_projection',coalesce(previous_guard,''),true);
 IF remaining<>0 THEN RAISE EXCEPTION 'Verified stock is unavailable' USING ERRCODE='P2101'; END IF;
 PERFORM priyopet_workspace.project_shared_stock(NEW.sku_id,stock_actor);
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_shared_shop_movement AFTER INSERT ON priyopet_sales.inventory_movements
 FOR EACH ROW EXECUTE FUNCTION priyopet_workspace.handle_shared_shop_movement();

CREATE FUNCTION priyopet_workspace.handle_lot_projection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected uuid;
BEGIN
 IF current_setting('priyopet.workspace_stock_projection',true) = 'defer' THEN RETURN NEW; END IF;
 SELECT sku_id INTO selected FROM priyopet_workspace.stock_links WHERE medicine_id=NEW.medicine_id;
 IF FOUND THEN PERFORM priyopet_workspace.project_shared_stock(selected); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER workspace_lot_stock_projection AFTER UPDATE OF on_hand,state,expires_on ON priyopet_workspace.stock_lots
 FOR EACH ROW WHEN (OLD.on_hand IS DISTINCT FROM NEW.on_hand OR OLD.state IS DISTINCT FROM NEW.state OR OLD.expires_on IS DISTINCT FROM NEW.expires_on)
 EXECUTE FUNCTION priyopet_workspace.handle_lot_projection();

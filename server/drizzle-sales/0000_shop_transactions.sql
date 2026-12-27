CREATE SCHEMA "priyopet_sales";
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."checkout_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"owner_realm" text DEFAULT 'customer' NOT NULL,
	"request_key" text NOT NULL,
	"fingerprint" text,
	"quote" text,
	"legacy_id" text,
	"order_id" uuid,
	"state" text NOT NULL,
	"created_at" timestamp with time zone,
	CONSTRAINT "checkout_attempts_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "checkout_attempts_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "sales_checkout_key_uq" UNIQUE("owner_id","request_key"),
	CONSTRAINT "sales_attempt_shape_ck" CHECK ("priyopet_sales"."checkout_attempts"."owner_realm" = 'customer' AND length("priyopet_sales"."checkout_attempts"."request_key") BETWEEN 1 AND 128
      AND "priyopet_sales"."checkout_attempts"."state" IN ('Committed','Held','Aborted') AND ("priyopet_sales"."checkout_attempts"."state" = 'Committed') = ("priyopet_sales"."checkout_attempts"."order_id" IS NOT NULL)
      AND ("priyopet_sales"."checkout_attempts"."legacy_id" IS NOT NULL OR ("priyopet_sales"."checkout_attempts"."fingerprint" IS NOT NULL AND "priyopet_sales"."checkout_attempts"."quote" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."shop_payment_claims" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"normalized_reference" text NOT NULL,
	"payment_namespace" text DEFAULT 'shop:bkash' NOT NULL,
	"method" text DEFAULT 'bKash' NOT NULL,
	"customer_confirmed" boolean,
	"amount_minor" bigint,
	"status" text NOT NULL,
	"active_claim" boolean NOT NULL,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "sales_claim_identity_uq" UNIQUE("order_id","payment_namespace","normalized_reference"),
	CONSTRAINT "sales_claim_shape_ck" CHECK (length("priyopet_sales"."shop_payment_claims"."normalized_reference") > 0 AND "priyopet_sales"."shop_payment_claims"."method" = 'bKash' AND "priyopet_sales"."shop_payment_claims"."payment_namespace" = 'shop:bkash'
      AND "priyopet_sales"."shop_payment_claims"."status" IN ('Pending Verification','Verified','Rejected') AND "priyopet_sales"."shop_payment_claims"."amount_minor" BETWEEN 0 AND 7036874417766399)
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."shop_payment_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_namespace" text DEFAULT 'shop:bkash' NOT NULL,
	"normalized_reference" text NOT NULL,
	"outcome" text NOT NULL,
	"operator_id" uuid,
	"operator_realm" text DEFAULT 'staff' NOT NULL,
	"operator_public_id" text,
	"decision_at" timestamp with time zone,
	"reason" text,
	"imported" boolean DEFAULT false NOT NULL,
	CONSTRAINT "shop_payment_decisions_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "sales_decision_shape_ck" CHECK ("priyopet_sales"."shop_payment_decisions"."operator_realm" = 'staff' AND "priyopet_sales"."shop_payment_decisions"."outcome" IN ('Verified','Rejected')
      AND ("priyopet_sales"."shop_payment_decisions"."imported" OR ("priyopet_sales"."shop_payment_decisions"."operator_id" IS NOT NULL AND "priyopet_sales"."shop_payment_decisions"."decision_at" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."order_reconciliation" (
	"source_record" text PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"code" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."order_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"status" text NOT NULL,
	"actor_id" uuid,
	"actor_label" text,
	"occurred_at" timestamp with time zone,
	CONSTRAINT "sales_history_position_uq" UNIQUE("order_id","position")
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."order_notification_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"event" text NOT NULL,
	"state" text DEFAULT 'Pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_intent_event_uq" UNIQUE("order_id","event")
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid,
	"sku_id" uuid,
	"product_public_id" text NOT NULL,
	"variant_public_id" text,
	"name" text NOT NULL,
	"image" text,
	"variant_label" text,
	"attributes" jsonb,
	"unit" text,
	"cart_line_id" text,
	"quantity" bigint NOT NULL,
	"regular_minor" bigint NOT NULL,
	"selling_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"discount_minor" bigint,
	"legacy" boolean DEFAULT false NOT NULL,
	CONSTRAINT "sales_line_pos_uq" UNIQUE("order_id","position"),
	CONSTRAINT "sales_line_stock_uq" UNIQUE("order_id","id","sku_id"),
	CONSTRAINT "sales_line_shape_ck" CHECK ("priyopet_sales"."order_lines"."position" >= 0 AND ("priyopet_sales"."order_lines"."sku_id" IS NULL OR "priyopet_sales"."order_lines"."product_id" IS NOT NULL)
      AND "priyopet_sales"."order_lines"."quantity" BETWEEN 1 AND 9007199254740991 AND "priyopet_sales"."order_lines"."regular_minor" BETWEEN 0 AND 7036874417766399
      AND "priyopet_sales"."order_lines"."selling_minor" BETWEEN 0 AND 7036874417766399 AND "priyopet_sales"."order_lines"."total_minor" BETWEEN 0 AND 7036874417766399
      AND ("priyopet_sales"."order_lines"."legacy" OR ("priyopet_sales"."order_lines"."sku_id" IS NOT NULL AND "priyopet_sales"."order_lines"."total_minor" = "priyopet_sales"."order_lines"."selling_minor" * "priyopet_sales"."order_lines"."quantity"
      AND "priyopet_sales"."order_lines"."discount_minor" IS NOT NULL AND "priyopet_sales"."order_lines"."discount_minor" = greatest("priyopet_sales"."order_lines"."regular_minor" - "priyopet_sales"."order_lines"."selling_minor",0) * "priyopet_sales"."order_lines"."quantity")))
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sku_id" uuid NOT NULL,
	"operation_key" text NOT NULL,
	"order_id" uuid,
	"line_id" uuid,
	"kind" text NOT NULL,
	"delta" bigint NOT NULL,
	"before_qty" bigint,
	"after_qty" bigint,
	"inventory_revision" bigint,
	"actor_id" uuid,
	"source_record" text,
	"reason" text NOT NULL,
	"occurred_at" timestamp with time zone,
	CONSTRAINT "sales_movement_effect_uq" UNIQUE("sku_id","operation_key"),
	CONSTRAINT "sales_movement_effect_ck" CHECK (
      abs("priyopet_sales"."inventory_movements"."delta") <= 9007199254740991 AND
      (("priyopet_sales"."inventory_movements"."kind" = 'Opening' AND "priyopet_sales"."inventory_movements"."before_qty" = 0 AND "priyopet_sales"."inventory_movements"."order_id" IS NULL AND "priyopet_sales"."inventory_movements"."line_id" IS NULL AND "priyopet_sales"."inventory_movements"."delta" >= 0)
        OR ("priyopet_sales"."inventory_movements"."kind" = 'Adjustment' AND "priyopet_sales"."inventory_movements"."order_id" IS NULL AND "priyopet_sales"."inventory_movements"."line_id" IS NULL AND "priyopet_sales"."inventory_movements"."delta" <> 0)
        OR ("priyopet_sales"."inventory_movements"."kind" IN ('Deduction','LegacyDeduction') AND "priyopet_sales"."inventory_movements"."delta" < 0 AND "priyopet_sales"."inventory_movements"."order_id" IS NOT NULL AND "priyopet_sales"."inventory_movements"."line_id" IS NOT NULL)
        OR ("priyopet_sales"."inventory_movements"."kind" IN ('Restoration','LegacyRestoration') AND "priyopet_sales"."inventory_movements"."delta" > 0 AND "priyopet_sales"."inventory_movements"."order_id" IS NOT NULL AND "priyopet_sales"."inventory_movements"."line_id" IS NOT NULL))
      AND (("priyopet_sales"."inventory_movements"."kind" IN ('LegacyDeduction','LegacyRestoration') AND "priyopet_sales"."inventory_movements"."before_qty" IS NULL AND "priyopet_sales"."inventory_movements"."after_qty" IS NULL AND "priyopet_sales"."inventory_movements"."source_record" IS NOT NULL)
        OR ("priyopet_sales"."inventory_movements"."kind" NOT IN ('LegacyDeduction','LegacyRestoration') AND "priyopet_sales"."inventory_movements"."before_qty" IS NOT NULL AND "priyopet_sales"."inventory_movements"."after_qty" IS NOT NULL
            AND "priyopet_sales"."inventory_movements"."after_qty" BETWEEN 0 AND 9007199254740991 AND "priyopet_sales"."inventory_movements"."after_qty" = "priyopet_sales"."inventory_movements"."before_qty" + "priyopet_sales"."inventory_movements"."delta")))
);
--> statement-breakpoint
CREATE TABLE "priyopet_sales"."orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"order_number" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"owner_realm" text DEFAULT 'customer' NOT NULL,
	"customer_name" text,
	"customer_email" text,
	"customer_phone" text,
	"shipping_name" text NOT NULL,
	"shipping_phone" text NOT NULL,
	"shipping_address" text NOT NULL,
	"shipping_district" text NOT NULL,
	"notes" text,
	"subtotal_minor" bigint NOT NULL,
	"delivery_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"currency" text DEFAULT 'BDT' NOT NULL,
	"status" text DEFAULT 'Pending' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"restoration" text,
	"restoration_issue" text,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	CONSTRAINT "orders_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "orders_legacy_id_unique" UNIQUE("legacy_id"),
	CONSTRAINT "orders_order_number_unique" UNIQUE("order_number"),
	CONSTRAINT "sales_order_owner_uq" UNIQUE("id","owner_id"),
	CONSTRAINT "sales_order_shape_ck" CHECK ("priyopet_sales"."orders"."owner_realm" = 'customer' AND "priyopet_sales"."orders"."public_id" ~ '^[a-f0-9]{24}$'
      AND ("priyopet_sales"."orders"."legacy_id" IS NULL OR "priyopet_sales"."orders"."legacy_id" = "priyopet_sales"."orders"."public_id") AND "priyopet_sales"."orders"."currency" = 'BDT'
      AND "priyopet_sales"."orders"."subtotal_minor" >= 0 AND "priyopet_sales"."orders"."delivery_minor" >= 0 AND "priyopet_sales"."orders"."total_minor" BETWEEN 0 AND 7036874417766399
      AND ("priyopet_sales"."orders"."legacy_id" IS NOT NULL OR ("priyopet_sales"."orders"."total_minor" = "priyopet_sales"."orders"."subtotal_minor" + "priyopet_sales"."orders"."delivery_minor" AND "priyopet_sales"."orders"."created_at" IS NOT NULL
      AND ("priyopet_sales"."orders"."status" = 'Cancelled') = NOT "priyopet_sales"."orders"."active"))
      AND "priyopet_sales"."orders"."status" IN ('Pending','Approved','Processing','Shipped','Delivered','Cancelled')
      AND ("priyopet_sales"."orders"."restoration" IS NULL OR "priyopet_sales"."orders"."restoration" IN ('Pending','Completed')))
);
--> statement-breakpoint
ALTER TABLE "priyopet_sales"."checkout_attempts" ADD CONSTRAINT "sales_attempt_customer_fk" FOREIGN KEY ("owner_id","owner_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."checkout_attempts" ADD CONSTRAINT "sales_attempt_order_owner_fk" FOREIGN KEY ("order_id","owner_id") REFERENCES "priyopet_sales"."orders"("id","owner_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."shop_payment_claims" ADD CONSTRAINT "shop_payment_claims_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "priyopet_sales"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."shop_payment_decisions" ADD CONSTRAINT "sales_decision_claim_fk" FOREIGN KEY ("order_id","payment_namespace","normalized_reference") REFERENCES "priyopet_sales"."shop_payment_claims"("order_id","payment_namespace","normalized_reference") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."shop_payment_decisions" ADD CONSTRAINT "sales_decision_staff_fk" FOREIGN KEY ("operator_id","operator_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_reconciliation" ADD CONSTRAINT "order_reconciliation_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "priyopet_sales"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_history" ADD CONSTRAINT "order_history_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "priyopet_sales"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_history" ADD CONSTRAINT "order_history_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_notification_intents" ADD CONSTRAINT "order_notification_intents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "priyopet_sales"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_lines" ADD CONSTRAINT "order_lines_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "priyopet_sales"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_lines" ADD CONSTRAINT "order_lines_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "priyopet_commerce"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."order_lines" ADD CONSTRAINT "sales_line_product_sku_fk" FOREIGN KEY ("product_id","sku_id") REFERENCES "priyopet_commerce"."skus"("product_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."inventory_movements" ADD CONSTRAINT "inventory_movements_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "priyopet_commerce"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."inventory_movements" ADD CONSTRAINT "inventory_movements_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "priyopet_identity"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."inventory_movements" ADD CONSTRAINT "sales_movement_line_fk" FOREIGN KEY ("order_id","line_id","sku_id") REFERENCES "priyopet_sales"."order_lines"("order_id","id","sku_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_sales"."orders" ADD CONSTRAINT "sales_order_customer_fk" FOREIGN KEY ("owner_id","owner_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_checkout_held_ux" ON "priyopet_sales"."checkout_attempts" USING btree ("owner_id") WHERE "priyopet_sales"."checkout_attempts"."state" = 'Held';--> statement-breakpoint
CREATE UNIQUE INDEX "sales_active_shop_reference_ux" ON "priyopet_sales"."shop_payment_claims" USING btree ("payment_namespace","normalized_reference") WHERE "priyopet_sales"."shop_payment_claims"."active_claim";--> statement-breakpoint
CREATE INDEX "sales_claim_lookup_ix" ON "priyopet_sales"."shop_payment_claims" USING btree ("payment_namespace","normalized_reference","status");--> statement-breakpoint
CREATE INDEX "sales_claim_search_ix" ON "priyopet_sales"."shop_payment_claims" USING gin ("reference" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "sales_verified_shop_reference_ux" ON "priyopet_sales"."shop_payment_decisions" USING btree ("payment_namespace","normalized_reference") WHERE "priyopet_sales"."shop_payment_decisions"."outcome" = 'Verified';--> statement-breakpoint
CREATE INDEX "sales_intent_pending_ix" ON "priyopet_sales"."order_notification_intents" USING btree ("created_at") WHERE "priyopet_sales"."order_notification_intents"."state" = 'Pending';--> statement-breakpoint
CREATE INDEX "sales_movement_history_ix" ON "priyopet_sales"."inventory_movements" USING btree ("sku_id","occurred_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "sales_movement_order_ix" ON "priyopet_sales"."inventory_movements" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_opening_sku_ux" ON "priyopet_sales"."inventory_movements" USING btree ("sku_id") WHERE "priyopet_sales"."inventory_movements"."kind" = 'Opening';--> statement-breakpoint
CREATE UNIQUE INDEX "sales_line_deduction_ux" ON "priyopet_sales"."inventory_movements" USING btree ("line_id") WHERE "priyopet_sales"."inventory_movements"."kind" IN ('Deduction','LegacyDeduction');--> statement-breakpoint
CREATE UNIQUE INDEX "sales_line_restoration_ux" ON "priyopet_sales"."inventory_movements" USING btree ("line_id") WHERE "priyopet_sales"."inventory_movements"."kind" IN ('Restoration','LegacyRestoration');--> statement-breakpoint
CREATE INDEX "sales_owner_history_ix" ON "priyopet_sales"."orders" USING btree ("owner_id","created_at" DESC NULLS LAST,"public_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sales_history_ix" ON "priyopet_sales"."orders" USING btree ("created_at" DESC NULLS LAST,"public_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sales_status_ix" ON "priyopet_sales"."orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "sales_number_search_ix" ON "priyopet_sales"."orders" USING gin ("order_number" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "sales_recipient_search_ix" ON "priyopet_sales"."orders" USING gin ("shipping_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "sales_phone_search_ix" ON "priyopet_sales"."orders" USING gin ("shipping_phone" gin_trgm_ops);
--> statement-breakpoint
-- Take one boundary snapshot per SKU already present in the 3B.3 foundation.
INSERT INTO "priyopet_sales"."inventory_movements"
  (sku_id, operation_key, kind, delta, before_qty, after_qty, inventory_revision, reason, occurred_at)
SELECT b.sku_id, 'opening', 'Opening', b.on_hand, 0, b.on_hand, p.inventory_revision,
       'Pre-journal PostgreSQL balance snapshot', statement_timestamp()
FROM "priyopet_commerce"."stock_balances" b
JOIN "priyopet_commerce"."skus" s ON s.id = b.sku_id
JOIN "priyopet_commerce"."products" p ON p.id = s.product_id;
--> statement-breakpoint
CREATE FUNCTION "priyopet_sales".protect_sales_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'orders' AND
      (to_jsonb(OLD) - ARRAY['status','active','restoration','restoration_issue','updated_at']) =
      (to_jsonb(NEW) - ARRAY['status','active','restoration','restoration_issue','updated_at']) THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'shop_payment_claims' AND
      (to_jsonb(OLD) - ARRAY['status','active_claim']) = (to_jsonb(NEW) - ARRAY['status','active_claim']) THEN
      IF OLD.status = NEW.status OR OLD.status = 'Pending Verification' THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'Sales evidence is immutable' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sales_order_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."orders"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_claim_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."shop_payment_claims"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_lines_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."order_lines"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_decisions_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."shop_payment_decisions"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_history_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."order_history"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_attempts_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."checkout_attempts"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE TRIGGER sales_movements_protect BEFORE UPDATE OR DELETE ON "priyopet_sales"."inventory_movements"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".protect_sales_evidence();
--> statement-breakpoint
CREATE FUNCTION "priyopet_sales".check_movement_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.after_qty IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "priyopet_commerce"."stock_balances" WHERE sku_id = NEW.sku_id AND on_hand = NEW.after_qty
  ) THEN
    RAISE EXCEPTION 'Inventory movement requires matching balance effect' USING ERRCODE = '23514';
  END IF;
  IF NEW.line_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "priyopet_sales"."order_lines" WHERE id = NEW.line_id AND quantity = abs(NEW.delta)
  ) THEN
    RAISE EXCEPTION 'Inventory movement quantity must match the order line' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind IN ('Restoration','LegacyRestoration') AND NOT EXISTS (
    SELECT 1 FROM "priyopet_sales"."inventory_movements"
    WHERE line_id = NEW.line_id AND kind IN ('Deduction','LegacyDeduction') AND delta = -NEW.delta
  ) THEN
    RAISE EXCEPTION 'Restoration requires one matching deduction' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sales_movement_evidence BEFORE INSERT ON "priyopet_sales"."inventory_movements"
FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".check_movement_evidence();
--> statement-breakpoint
CREATE FUNCTION "priyopet_sales".check_decision_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "priyopet_sales"."shop_payment_claims" c
    LEFT JOIN "priyopet_sales"."shop_payment_decisions" d ON d.order_id = c.order_id
    WHERE c.order_id = NEW.order_id AND (
      (c.status = 'Pending Verification' AND d.order_id IS NULL) OR c.status = d.outcome
    )
  ) THEN
    RAISE EXCEPTION 'Payment claim and decision disagree' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sales_claim_decision_guard AFTER INSERT OR UPDATE ON "priyopet_sales"."shop_payment_claims"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".check_decision_state();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sales_decision_claim_guard AFTER INSERT ON "priyopet_sales"."shop_payment_decisions"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "priyopet_sales".check_decision_state();

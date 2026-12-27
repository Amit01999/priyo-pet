CREATE SCHEMA "priyopet_commerce";
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."stock_balances" (
	"sku_id" uuid PRIMARY KEY NOT NULL,
	"on_hand" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "commerce_balance_quantity_ck" CHECK ("priyopet_commerce"."stock_balances"."on_hand" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."cart_lines" (
	"cart_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"sku_id" uuid NOT NULL,
	"line_id" text NOT NULL,
	"quantity" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "cart_lines_cart_id_sku_id_pk" PRIMARY KEY("cart_id","sku_id"),
	CONSTRAINT "cart_lines_line_id_unique" UNIQUE("line_id"),
	CONSTRAINT "commerce_line_qty_ck" CHECK ("priyopet_commerce"."cart_lines"."quantity" BETWEEN 1 AND 9007199254740991 AND length("priyopet_commerce"."cart_lines"."line_id") BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."carts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"account_id" uuid NOT NULL,
	"account_realm" text DEFAULT 'customer' NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "carts_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "carts_account_id_unique" UNIQUE("account_id"),
	CONSTRAINT "commerce_cart_identity_ck" CHECK ("priyopet_commerce"."carts"."account_realm" = 'customer' AND "priyopet_commerce"."carts"."public_id" ~ '^[a-f0-9]{24}$'
      AND ("priyopet_commerce"."carts"."legacy_id" IS NULL OR "priyopet_commerce"."carts"."legacy_id" = "priyopet_commerce"."carts"."public_id") AND "priyopet_commerce"."carts"."revision" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "categories_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "commerce_category_identity_ck" CHECK ("priyopet_commerce"."categories"."public_id" ~ '^[a-f0-9]{24}$' AND
      ("priyopet_commerce"."categories"."legacy_id" IS NULL OR "priyopet_commerce"."categories"."legacy_id" = "priyopet_commerce"."categories"."public_id") AND length("priyopet_commerce"."categories"."name") > 0
      AND length("priyopet_commerce"."categories"."slug") > 0 AND ("priyopet_commerce"."categories"."archived_at" IS NULL OR NOT "priyopet_commerce"."categories"."active"))
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."product_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"url" text NOT NULL,
	"provider_public_id" text,
	"registry_confirmed" boolean DEFAULT false NOT NULL,
	"detached_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "commerce_image_state_ck" CHECK ("priyopet_commerce"."product_images"."position" >= 0 AND length("priyopet_commerce"."product_images"."url") > 0
      AND (NOT "priyopet_commerce"."product_images"."registry_confirmed" OR "priyopet_commerce"."product_images"."provider_public_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"category_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"brand" text,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"has_variants" boolean DEFAULT false NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"catalog_revision" bigint DEFAULT 0 NOT NULL,
	"inventory_revision" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "products_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "commerce_product_identity_ck" CHECK ("priyopet_commerce"."products"."public_id" ~ '^[a-f0-9]{24}$' AND
      ("priyopet_commerce"."products"."legacy_id" IS NULL OR "priyopet_commerce"."products"."legacy_id" = "priyopet_commerce"."products"."public_id") AND length("priyopet_commerce"."products"."name") > 0 AND length("priyopet_commerce"."products"."slug") > 0
      AND ("priyopet_commerce"."products"."archived_at" IS NULL OR NOT "priyopet_commerce"."products"."enabled") AND "priyopet_commerce"."products"."catalog_revision" BETWEEN 0 AND 9007199254740991
      AND "priyopet_commerce"."products"."inventory_revision" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."shop_settings" (
	"slot" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"public_id" text NOT NULL,
	"legacy_id" text,
	"delivery_minor" bigint NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "shop_settings_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "commerce_settings_singleton_ck" CHECK ("priyopet_commerce"."shop_settings"."slot" = 1 AND "priyopet_commerce"."shop_settings"."public_id" ~ '^[a-f0-9]{24}$'
    AND ("priyopet_commerce"."shop_settings"."legacy_id" IS NULL OR "priyopet_commerce"."shop_settings"."legacy_id" = "priyopet_commerce"."shop_settings"."public_id")
    AND "priyopet_commerce"."shop_settings"."delivery_minor" BETWEEN 0 AND 7036874417766399 AND "priyopet_commerce"."shop_settings"."revision" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "priyopet_commerce"."skus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" text,
	"legacy_variant_id" text,
	"label" text,
	"previous_labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"regular_minor" bigint,
	"selling_minor" bigint,
	"enabled" boolean DEFAULT true NOT NULL,
	"retired" boolean DEFAULT false NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "commerce_sku_product_id_uq" UNIQUE("product_id","id"),
	CONSTRAINT "commerce_sku_identity_ck" CHECK ((("priyopet_commerce"."skus"."variant_id" IS NULL AND "priyopet_commerce"."skus"."label" IS NULL) OR
      ("priyopet_commerce"."skus"."variant_id" IS NOT NULL AND "priyopet_commerce"."skus"."variant_id" ~ '^[a-f0-9]{24}$' AND "priyopet_commerce"."skus"."label" IS NOT NULL AND length("priyopet_commerce"."skus"."label") > 0))
      AND ("priyopet_commerce"."skus"."legacy_variant_id" IS NULL OR ("priyopet_commerce"."skus"."variant_id" IS NOT NULL AND "priyopet_commerce"."skus"."legacy_variant_id" = "priyopet_commerce"."skus"."variant_id"))
      AND ("priyopet_commerce"."skus"."retired_at" IS NULL OR "priyopet_commerce"."skus"."retired") AND (NOT "priyopet_commerce"."skus"."retired" OR NOT "priyopet_commerce"."skus"."enabled") AND "priyopet_commerce"."skus"."position" >= 0),
	CONSTRAINT "commerce_sku_price_ck" CHECK (("priyopet_commerce"."skus"."variant_id" IS NULL OR
      ("priyopet_commerce"."skus"."regular_minor" IS NOT NULL AND "priyopet_commerce"."skus"."selling_minor" IS NOT NULL))
      AND "priyopet_commerce"."skus"."regular_minor" BETWEEN 0 AND 7036874417766399 AND "priyopet_commerce"."skus"."selling_minor" BETWEEN 0 AND 7036874417766399)
);
--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."stock_balances" ADD CONSTRAINT "stock_balances_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "priyopet_commerce"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."cart_lines" ADD CONSTRAINT "cart_lines_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "priyopet_commerce"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."cart_lines" ADD CONSTRAINT "commerce_cart_product_sku_fk" FOREIGN KEY ("product_id","sku_id") REFERENCES "priyopet_commerce"."skus"("product_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Keep the identity migration history intact. This candidate key supports the
-- realm-aware foreign key, so a staff UUID cannot own a commerce cart.
CREATE UNIQUE INDEX "commerce_identity_account_realm_ux" ON "priyopet_identity"."accounts" ("id", "realm");
--> statement-breakpoint
CREATE INDEX "commerce_identity_customer_name_trgm_idx" ON "priyopet_identity"."accounts" USING gin ("name" gin_trgm_ops) WHERE "realm" = 'customer';
--> statement-breakpoint
CREATE INDEX "commerce_identity_customer_email_trgm_idx" ON "priyopet_identity"."accounts" USING gin ("email" gin_trgm_ops) WHERE "realm" = 'customer';
--> statement-breakpoint
CREATE INDEX "commerce_identity_customer_phone_trgm_idx" ON "priyopet_identity"."accounts" USING gin ("phone" gin_trgm_ops) WHERE "realm" = 'customer';
--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."carts" ADD CONSTRAINT "commerce_cart_customer_fk" FOREIGN KEY ("account_id","account_realm") REFERENCES "priyopet_identity"."accounts"("id","realm") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."product_images" ADD CONSTRAINT "product_images_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "priyopet_commerce"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "priyopet_commerce"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priyopet_commerce"."skus" ADD CONSTRAINT "skus_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "priyopet_commerce"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_category_slug_live_ux" ON "priyopet_commerce"."categories" USING btree ("slug") WHERE "priyopet_commerce"."categories"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "commerce_category_name_trgm_idx" ON "priyopet_commerce"."categories" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_image_position_live_ux" ON "priyopet_commerce"."product_images" USING btree ("product_id","position") WHERE "priyopet_commerce"."product_images"."detached_at" IS NULL;--> statement-breakpoint
CREATE INDEX "commerce_image_provider_idx" ON "priyopet_commerce"."product_images" USING btree ("provider_public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_product_slug_live_ux" ON "priyopet_commerce"."products" USING btree ("slug") WHERE "priyopet_commerce"."products"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "commerce_product_category_idx" ON "priyopet_commerce"."products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "commerce_product_page_idx" ON "priyopet_commerce"."products" USING btree ("created_at","public_id") WHERE "priyopet_commerce"."products"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "commerce_product_name_trgm_idx" ON "priyopet_commerce"."products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "commerce_product_description_trgm_idx" ON "priyopet_commerce"."products" USING gin ("description" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_sku_base_ux" ON "priyopet_commerce"."skus" USING btree ("product_id") WHERE "priyopet_commerce"."skus"."variant_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_sku_variant_ux" ON "priyopet_commerce"."skus" USING btree ("product_id","variant_id") WHERE "priyopet_commerce"."skus"."variant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "commerce_sku_selling_idx" ON "priyopet_commerce"."skus" USING btree ("product_id","selling_minor") WHERE "priyopet_commerce"."skus"."enabled" AND NOT "priyopet_commerce"."skus"."retired";

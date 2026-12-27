import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts } from '../identity/tables.js';

const date = (name: string) => timestamp(name, { withTimezone: true });
const amount = (name: string) => bigint(name, { mode: 'bigint' });
const version = (name: string) => bigint(name, { mode: 'number' }).notNull().default(0);
const history = () => ({
  createdAt: date('created_at').defaultNow(),
  updatedAt: date('updated_at').defaultNow(),
});
const identifier = (name = 'public_id') => text(name).notNull();
export const commerceSchemaName = 'priyopet_commerce';
// The old JSON contract uses numbers. At this ceiling IEEE 754 spacing remains below one poisha.
export const maxMinor = 7_036_874_417_766_399n;
export const maxQuantity = Number.MAX_SAFE_INTEGER;

export function defineCommerceTables(namespace = commerceSchemaName, accountTable = accounts) {
  const schema = pgSchema(namespace);
  const categories = schema.table(
    'categories',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      publicId: identifier().unique(),
      legacyId: text('legacy_id'),
      name: text('name').notNull(),
      slug: text('slug').notNull(),
      active: boolean('active').notNull().default(true),
      archivedAt: date('archived_at'),
      ...history(),
    },
    (t) => [
      uniqueIndex('commerce_category_slug_live_ux')
        .on(t.slug)
        .where(sql`${t.archivedAt} IS NULL`),
      index('commerce_category_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
      check(
        'commerce_category_identity_ck',
        sql`${t.publicId} ~ '^[a-f0-9]{24}$' AND
      (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId}) AND length(${t.name}) > 0
      AND length(${t.slug}) > 0 AND (${t.archivedAt} IS NULL OR NOT ${t.active})`,
      ),
    ],
  );
  const products = schema.table(
    'products',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      publicId: identifier().unique(),
      legacyId: text('legacy_id'),
      categoryId: uuid('category_id').references(() => categories.id),
      name: text('name').notNull(),
      slug: text('slug').notNull(),
      description: text('description').notNull().default(''),
      brand: text('brand'),
      attributes: jsonb('attributes').$type<Record<string, string>>().notNull().default({}),
      hasVariants: boolean('has_variants').notNull().default(false),
      featured: boolean('featured').notNull().default(false),
      enabled: boolean('enabled').notNull().default(true),
      archivedAt: date('archived_at'),
      catalogRevision: version('catalog_revision'),
      inventoryRevision: version('inventory_revision'),
      ...history(),
    },
    (t) => [
      uniqueIndex('commerce_product_slug_live_ux')
        .on(t.slug)
        .where(sql`${t.archivedAt} IS NULL`),
      index('commerce_product_category_idx').on(t.categoryId),
      index('commerce_product_page_idx')
        .on(t.createdAt, t.publicId)
        .where(sql`${t.archivedAt} IS NULL`),
      index('commerce_product_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
      index('commerce_product_description_trgm_idx').using('gin', t.description.op('gin_trgm_ops')),
      check(
        'commerce_product_identity_ck',
        sql`${t.publicId} ~ '^[a-f0-9]{24}$' AND
      (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId}) AND length(${t.name}) > 0 AND length(${t.slug}) > 0
      AND (${t.archivedAt} IS NULL OR NOT ${t.enabled}) AND ${t.catalogRevision} BETWEEN 0 AND 9007199254740991
      AND ${t.inventoryRevision} BETWEEN 0 AND 9007199254740991`,
      ),
    ],
  );
  const skus = schema.table(
    'skus',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id),
      variantId: text('variant_id'),
      legacyVariantId: text('legacy_variant_id'),
      label: text('label'),
      previousLabels: jsonb('previous_labels').$type<string[]>().notNull().default([]),
      attributes: jsonb('attributes').$type<Record<string, string>>().notNull().default({}),
      position: integer('position').notNull().default(0),
      regularMinor: amount('regular_minor'),
      sellingMinor: amount('selling_minor'),
      enabled: boolean('enabled').notNull().default(true),
      retired: boolean('retired').notNull().default(false),
      retiredAt: date('retired_at'),
      ...history(),
    },
    (t) => [
      unique('commerce_sku_product_id_uq').on(t.productId, t.id),
      uniqueIndex('commerce_sku_base_ux')
        .on(t.productId)
        .where(sql`${t.variantId} IS NULL`),
      uniqueIndex('commerce_sku_variant_ux')
        .on(t.productId, t.variantId)
        .where(sql`${t.variantId} IS NOT NULL`),
      index('commerce_sku_selling_idx')
        .on(t.productId, t.sellingMinor)
        .where(sql`${t.enabled} AND NOT ${t.retired}`),
      check(
        'commerce_sku_identity_ck',
        sql`((${t.variantId} IS NULL AND ${t.label} IS NULL) OR
      (${t.variantId} IS NOT NULL AND ${t.variantId} ~ '^[a-f0-9]{24}$' AND ${t.label} IS NOT NULL AND length(${t.label}) > 0))
      AND (${t.legacyVariantId} IS NULL OR (${t.variantId} IS NOT NULL AND ${t.legacyVariantId} = ${t.variantId}))
      AND (${t.retiredAt} IS NULL OR ${t.retired}) AND (NOT ${t.retired} OR NOT ${t.enabled}) AND ${t.position} >= 0`,
      ),
      check(
        'commerce_sku_price_ck',
        sql`(${t.variantId} IS NULL OR
      (${t.regularMinor} IS NOT NULL AND ${t.sellingMinor} IS NOT NULL))
      AND ${t.regularMinor} BETWEEN 0 AND 7036874417766399 AND ${t.sellingMinor} BETWEEN 0 AND 7036874417766399`,
      ),
    ],
  );
  const balances = schema.table(
    'stock_balances',
    {
      skuId: uuid('sku_id')
        .primaryKey()
        .references(() => skus.id),
      onHand: bigint('on_hand', { mode: 'number' }).notNull(),
      ...history(),
    },
    (t) => [check('commerce_balance_quantity_ck', sql`${t.onHand} BETWEEN 0 AND 9007199254740991`)],
  );
  const images = schema.table(
    'product_images',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id),
      position: integer('position').notNull(),
      url: text('url').notNull(),
      providerPublicId: text('provider_public_id'),
      registryConfirmed: boolean('registry_confirmed').notNull().default(false),
      detachedAt: date('detached_at'),
      ...history(),
    },
    (t) => [
      uniqueIndex('commerce_image_position_live_ux')
        .on(t.productId, t.position)
        .where(sql`${t.detachedAt} IS NULL`),
      index('commerce_image_provider_idx').on(t.providerPublicId),
      check(
        'commerce_image_state_ck',
        sql`${t.position} >= 0 AND length(${t.url}) > 0
      AND (NOT ${t.registryConfirmed} OR ${t.providerPublicId} IS NOT NULL)`,
      ),
    ],
  );
  const settings = schema.table(
    'shop_settings',
    {
      slot: integer('slot').primaryKey().default(1),
      publicId: identifier().unique(),
      legacyId: text('legacy_id'),
      deliveryMinor: amount('delivery_minor').notNull(),
      revision: version('revision'),
      ...history(),
    },
    (t) => [
      check(
        'commerce_settings_singleton_ck',
        sql`${t.slot} = 1 AND ${t.publicId} ~ '^[a-f0-9]{24}$'
    AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId})
    AND ${t.deliveryMinor} BETWEEN 0 AND 7036874417766399 AND ${t.revision} BETWEEN 0 AND 9007199254740991`,
      ),
    ],
  );
  const carts = schema.table(
    'carts',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      publicId: identifier().unique(),
      legacyId: text('legacy_id'),
      accountId: uuid('account_id').notNull().unique(),
      accountRealm: text('account_realm', { enum: ['customer', 'staff'] })
        .notNull()
        .default('customer'),
      revision: version('revision'),
      ...history(),
    },
    (t) => [
      foreignKey({
        name: 'commerce_cart_customer_fk',
        columns: [t.accountId, t.accountRealm],
        foreignColumns: [accountTable.id, accountTable.realm],
      }),
      check(
        'commerce_cart_identity_ck',
        sql`${t.accountRealm} = 'customer' AND ${t.publicId} ~ '^[a-f0-9]{24}$'
      AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId}) AND ${t.revision} BETWEEN 0 AND 9007199254740991`,
      ),
    ],
  );
  const cartLines = schema.table(
    'cart_lines',
    {
      cartId: uuid('cart_id')
        .notNull()
        .references(() => carts.id, { onDelete: 'cascade' }),
      productId: uuid('product_id').notNull(),
      skuId: uuid('sku_id').notNull(),
      lineId: text('line_id').notNull().unique(),
      quantity: bigint('quantity', { mode: 'number' }).notNull(),
      ...history(),
    },
    (t) => [
      primaryKey({ columns: [t.cartId, t.skuId] }),
      foreignKey({
        name: 'commerce_cart_product_sku_fk',
        columns: [t.productId, t.skuId],
        foreignColumns: [skus.productId, skus.id],
      }),
      check(
        'commerce_line_qty_ck',
        sql`${t.quantity} BETWEEN 1 AND 9007199254740991 AND length(${t.lineId}) BETWEEN 1 AND 128`,
      ),
    ],
  );
  return { schema, categories, products, skus, balances, images, settings, carts, cartLines };
}
export type CommerceTables = ReturnType<typeof defineCommerceTables>;

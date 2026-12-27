import { sql } from 'drizzle-orm';
import { bigint, boolean, check, foreignKey, index, integer, jsonb, pgSchema, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { ORDER_STATUS, PAYMENT_STATUS } from '../../../config/constants.js';
import { accounts } from '../identity/tables.js';
import { commerceSchemaName, defineCommerceTables, type CommerceTables } from '../commerce/schema.js';

type Catalog = Pick<CommerceTables, 'schema' | 'skus' | 'products'>;
const date = (name: string) => timestamp(name, { withTimezone: true });
const minor = (name: string) => bigint(name, { mode: 'bigint' });
const quantity = (name: string) => bigint(name, { mode: 'number' });

export function defineSalesTables(catalog: Catalog = defineCommerceTables(), users = accounts) {
  const { skus, products } = catalog;
  const schema = pgSchema(catalog.schema.schemaName === commerceSchemaName ? 'priyopet_sales' : `${catalog.schema.schemaName}_sales`);
  const orders = schema.table('orders', {
    id: uuid('id').defaultRandom().primaryKey(), publicId: text('public_id').notNull().unique(), legacyId: text('legacy_id').unique(),
    number: text('order_number').notNull().unique(), owner: uuid('owner_id').notNull(),
    realm: text('owner_realm', { enum: ['customer', 'staff'] }).notNull().default('customer'),
    customerName: text('customer_name'), customerEmail: text('customer_email'), customerPhone: text('customer_phone'),
    shippingName: text('shipping_name').notNull(), shippingPhone: text('shipping_phone').notNull(),
    shippingAddress: text('shipping_address').notNull(), shippingDistrict: text('shipping_district').notNull(), notes: text('notes'),
    subtotal: minor('subtotal_minor').notNull(), delivery: minor('delivery_minor').notNull(), total: minor('total_minor').notNull(),
    currency: text('currency').notNull().default('BDT'),
    status: text('status', { enum: ORDER_STATUS }).notNull().default('Pending'),
    active: boolean('active').notNull().default(true),
    restoration: text('restoration', { enum: ['Pending', 'Completed'] }),
    restorationIssue: text('restoration_issue'),
    createdAt: date('created_at'), updatedAt: date('updated_at'),
  }, (t) => [
    foreignKey({ name: 'sales_order_customer_fk', columns: [t.owner, t.realm], foreignColumns: [users.id, users.realm] }),
    unique('sales_order_owner_uq').on(t.id, t.owner),
    check('sales_order_shape_ck', sql`${t.realm} = 'customer' AND ${t.publicId} ~ '^[a-f0-9]{24}$'
      AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId}) AND ${t.currency} = 'BDT'
      AND ${t.subtotal} >= 0 AND ${t.delivery} >= 0 AND ${t.total} BETWEEN 0 AND 7036874417766399
      AND (${t.legacyId} IS NOT NULL OR (${t.total} = ${t.subtotal} + ${t.delivery} AND ${t.createdAt} IS NOT NULL
      AND (${t.status} = 'Cancelled') = NOT ${t.active}))
      AND ${t.status} IN ('Pending','Approved','Processing','Shipped','Delivered','Cancelled')
      AND (${t.restoration} IS NULL OR ${t.restoration} IN ('Pending','Completed'))`),
    index('sales_owner_history_ix').on(t.owner, t.createdAt.desc().nullsLast(), t.publicId.desc()),
    index('sales_history_ix').on(t.createdAt.desc().nullsLast(), t.publicId.desc()),
    index('sales_status_ix').on(t.status, t.createdAt),
    index('sales_number_search_ix').using('gin', t.number.op('gin_trgm_ops')),
    index('sales_recipient_search_ix').using('gin', t.shippingName.op('gin_trgm_ops')),
    index('sales_phone_search_ix').using('gin', t.shippingPhone.op('gin_trgm_ops')),
  ]);

  const lines = schema.table('order_lines', {
    id: uuid('id').defaultRandom().primaryKey(), orderId: uuid('order_id').notNull().references(() => orders.id),
    position: integer('position').notNull(), productId: uuid('product_id').references(() => products.id), skuId: uuid('sku_id'),
    productPublicId: text('product_public_id').notNull(), variantPublicId: text('variant_public_id'),
    name: text('name').notNull(), image: text('image'), variantLabel: text('variant_label'),
    attributes: jsonb('attributes').$type<Record<string, string>>(), unit: text('unit'),
    cartLineId: text('cart_line_id'), quantity: quantity('quantity').notNull(),
    regular: minor('regular_minor').notNull(), selling: minor('selling_minor').notNull(), total: minor('total_minor').notNull(),
    discount: minor('discount_minor'), legacy: boolean('legacy').notNull().default(false),
  }, (t) => [
    unique('sales_line_pos_uq').on(t.orderId, t.position), unique('sales_line_stock_uq').on(t.orderId, t.id, t.skuId),
    foreignKey({ name: 'sales_line_product_sku_fk', columns: [t.productId, t.skuId], foreignColumns: [skus.productId, skus.id] }),
    check('sales_line_shape_ck', sql`${t.position} >= 0 AND (${t.skuId} IS NULL OR ${t.productId} IS NOT NULL)
      AND ${t.quantity} BETWEEN 1 AND 9007199254740991 AND ${t.regular} BETWEEN 0 AND 7036874417766399
      AND ${t.selling} BETWEEN 0 AND 7036874417766399 AND ${t.total} BETWEEN 0 AND 7036874417766399
      AND (${t.legacy} OR (${t.skuId} IS NOT NULL AND ${t.total} = ${t.selling} * ${t.quantity}
      AND ${t.discount} IS NOT NULL AND ${t.discount} = greatest(${t.regular} - ${t.selling},0) * ${t.quantity}))`),
  ]);

  const claims = schema.table('shop_payment_claims', {
    orderId: uuid('order_id').primaryKey().references(() => orders.id), reference: text('reference').notNull(),
    normalized: text('normalized_reference').notNull(), namespace: text('payment_namespace').notNull().default('shop:bkash'),
    method: text('method').notNull().default('bKash'), confirmedByCustomer: boolean('customer_confirmed'),
    amount: minor('amount_minor'), status: text('status', { enum: PAYMENT_STATUS }).notNull(),
    active: boolean('active_claim').notNull(), submittedAt: date('submitted_at'),
  }, (t) => [
    unique('sales_claim_identity_uq').on(t.orderId, t.namespace, t.normalized),
    uniqueIndex('sales_active_shop_reference_ux').on(t.namespace, t.normalized).where(sql`${t.active}`),
    index('sales_claim_lookup_ix').on(t.namespace, t.normalized, t.status),
    index('sales_claim_search_ix').using('gin', t.reference.op('gin_trgm_ops')),
    check('sales_claim_shape_ck', sql`length(${t.normalized}) > 0 AND ${t.method} = 'bKash' AND ${t.namespace} = 'shop:bkash'
      AND ${t.status} IN ('Pending Verification','Verified','Rejected') AND ${t.amount} BETWEEN 0 AND 7036874417766399`),
  ]);

  const decisions = schema.table('shop_payment_decisions', {
    id: uuid('id').defaultRandom().primaryKey(), orderId: uuid('order_id').notNull().unique(),
    namespace: text('payment_namespace').notNull().default('shop:bkash'), normalized: text('normalized_reference').notNull(),
    outcome: text('outcome', { enum: ['Verified', 'Rejected'] }).notNull(),
    operator: uuid('operator_id'), operatorRealm: text('operator_realm', { enum: ['staff', 'customer'] }).notNull().default('staff'),
    operatorPublicId: text('operator_public_id'), decisionAt: date('decision_at'), reason: text('reason'),
    imported: boolean('imported').notNull().default(false),
  }, (t) => [
    foreignKey({ name: 'sales_decision_claim_fk', columns: [t.orderId, t.namespace, t.normalized], foreignColumns: [claims.orderId, claims.namespace, claims.normalized] }),
    foreignKey({ name: 'sales_decision_staff_fk', columns: [t.operator, t.operatorRealm], foreignColumns: [users.id, users.realm] }),
    uniqueIndex('sales_verified_shop_reference_ux').on(t.namespace, t.normalized).where(sql`${t.outcome} = 'Verified'`),
    check('sales_decision_shape_ck', sql`${t.operatorRealm} = 'staff' AND ${t.outcome} IN ('Verified','Rejected')
      AND (${t.imported} OR (${t.operator} IS NOT NULL AND ${t.decisionAt} IS NOT NULL))`),
  ]);

  const attempts = schema.table('checkout_attempts', {
    id: uuid('id').defaultRandom().primaryKey(), owner: uuid('owner_id').notNull(),
    realm: text('owner_realm', { enum: ['customer', 'staff'] }).notNull().default('customer'),
    key: text('request_key').notNull(), fingerprint: text('fingerprint'), quote: text('quote'), legacyId: text('legacy_id').unique(),
    orderId: uuid('order_id').unique(),
    state: text('state', { enum: ['Committed', 'Held', 'Aborted'] }).notNull(),
    createdAt: date('created_at'),
  }, (t) => [
    unique('sales_checkout_key_uq').on(t.owner, t.key),
    foreignKey({ name: 'sales_attempt_customer_fk', columns: [t.owner, t.realm], foreignColumns: [users.id, users.realm] }),
    foreignKey({ name: 'sales_attempt_order_owner_fk', columns: [t.orderId, t.owner], foreignColumns: [orders.id, orders.owner] }),
    check('sales_attempt_shape_ck', sql`${t.realm} = 'customer' AND length(${t.key}) BETWEEN 1 AND 128
      AND ${t.state} IN ('Committed','Held','Aborted') AND (${t.state} = 'Committed') = (${t.orderId} IS NOT NULL)
      AND (${t.legacyId} IS NOT NULL OR (${t.fingerprint} IS NOT NULL AND ${t.quote} IS NOT NULL))`),
    uniqueIndex('sales_checkout_held_ux').on(t.owner).where(sql`${t.state} = 'Held'`),
  ]);

  const history = schema.table('order_history', {
    id: uuid('id').defaultRandom().primaryKey(), orderId: uuid('order_id').notNull().references(() => orders.id),
    position: integer('position').notNull(), status: text('status').notNull(),
    actor: uuid('actor_id').references(() => users.id), actorLabel: text('actor_label'), at: date('occurred_at'),
  }, (t) => [unique('sales_history_position_uq').on(t.orderId, t.position)]);

  const movements = schema.table('inventory_movements', {
    id: uuid('id').defaultRandom().primaryKey(), skuId: uuid('sku_id').notNull().references(() => skus.id),
    key: text('operation_key').notNull(), orderId: uuid('order_id'), lineId: uuid('line_id'),
    kind: text('kind', { enum: ['Opening', 'Adjustment', 'Deduction', 'Restoration', 'LegacyDeduction', 'LegacyRestoration'] }).notNull(),
    delta: quantity('delta').notNull(), before: quantity('before_qty'), after: quantity('after_qty'),
    revision: quantity('inventory_revision'), actor: uuid('actor_id').references(() => users.id),
    source: text('source_record'), reason: text('reason').notNull(), occurredAt: date('occurred_at'),
  }, (t) => [
    unique('sales_movement_effect_uq').on(t.skuId, t.key),
    foreignKey({ name: 'sales_movement_line_fk', columns: [t.orderId, t.lineId, t.skuId], foreignColumns: [lines.orderId, lines.id, lines.skuId] }),
    index('sales_movement_history_ix').on(t.skuId, t.occurredAt.desc().nullsLast(), t.id),
    index('sales_movement_order_ix').on(t.orderId),
    uniqueIndex('sales_opening_sku_ux').on(t.skuId).where(sql`${t.kind} = 'Opening'`),
    uniqueIndex('sales_line_deduction_ux').on(t.lineId).where(sql`${t.kind} IN ('Deduction','LegacyDeduction')`),
    uniqueIndex('sales_line_restoration_ux').on(t.lineId).where(sql`${t.kind} IN ('Restoration','LegacyRestoration')`),
    check('sales_movement_effect_ck', sql`
      abs(${t.delta}) <= 9007199254740991 AND
      ((${t.kind} = 'Opening' AND ${t.before} = 0 AND ${t.orderId} IS NULL AND ${t.lineId} IS NULL AND ${t.delta} >= 0)
        OR (${t.kind} = 'Adjustment' AND ${t.orderId} IS NULL AND ${t.lineId} IS NULL AND ${t.delta} <> 0)
        OR (${t.kind} IN ('Deduction','LegacyDeduction') AND ${t.delta} < 0 AND ${t.orderId} IS NOT NULL AND ${t.lineId} IS NOT NULL)
        OR (${t.kind} IN ('Restoration','LegacyRestoration') AND ${t.delta} > 0 AND ${t.orderId} IS NOT NULL AND ${t.lineId} IS NOT NULL))
      AND ((${t.kind} IN ('LegacyDeduction','LegacyRestoration') AND ${t.before} IS NULL AND ${t.after} IS NULL AND ${t.source} IS NOT NULL)
        OR (${t.kind} NOT IN ('LegacyDeduction','LegacyRestoration') AND ${t.before} IS NOT NULL AND ${t.after} IS NOT NULL
            AND ${t.after} BETWEEN 0 AND 9007199254740991 AND ${t.after} = ${t.before} + ${t.delta}))`),
  ]);

  const exceptions = schema.table('order_reconciliation', {
    source: text('source_record').primaryKey(), orderId: uuid('order_id').references(() => orders.id),
    code: text('code').notNull(), evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull(),
    recordedAt: date('recorded_at').notNull().defaultNow(),
  });

  const intents = schema.table('order_notification_intents', {
    id: uuid('id').defaultRandom().primaryKey(), orderId: uuid('order_id').notNull().references(() => orders.id),
    event: text('event', { enum: ['Order received', 'Payment verified', 'Payment rejected'] }).notNull(),
    state: text('state', { enum: ['Pending', 'Dispatching', 'Accepted', 'Failed', 'Uncertain'] }).notNull().default('Pending'),
    createdAt: date('created_at').notNull().defaultNow(),
  }, (t) => [unique('sales_intent_event_uq').on(t.orderId, t.event), index('sales_intent_pending_ix').on(t.createdAt).where(sql`${t.state} = 'Pending'`)]);

  return { orders, lines, claims, decisions, attempts, history, movements, exceptions, intents };
}

export type SalesTables = ReturnType<typeof defineSalesTables>;

import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ORDER_STATUS, PAYMENT_STATUS } from '../../../config/constants.js';
import { hashToken } from '../../../utils/tokens.js';
import { accountFor, poisha, publicId, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import { lockShopReference, normalizeShopReference } from './checkout.js';

const sourceId = z.string().transform(publicId);
const nullableDate = z.date().nullish();
const money = z.union([z.number(), z.string()]).transform(poisha);
const rawOrder = z.object({
  _id: sourceId, customerId: sourceId, orderNumber: z.string().min(1),
  createdAt: nullableDate, updatedAt: nullableDate,
  checkoutState: z.enum(['Validating', 'Reserving', 'Aborting', 'Aborted', 'Committed', 'Completed']).optional(),
  checkoutKey: z.string().min(1).max(128).optional(), checkoutQuote: z.string().optional(), checkoutFingerprint: z.string().optional(),
  orderStatus: z.enum(ORDER_STATUS), paymentStatus: z.enum(PAYMENT_STATUS),
  paymentMethod: z.literal('bKash'), paymentReference: z.string().trim().min(1), paymentAmount: money.nullish(),
  paymentConfirmedByUser: z.boolean().nullish(), verifiedBy: sourceId.nullish(), verifiedAt: nullableDate,
  paymentRejectionReason: z.string().optional(), isActive: z.boolean().optional(),
  shippingName: z.string(), shippingPhone: z.string(), shippingAddress: z.string(), shippingDistrict: z.string(), notes: z.string().nullish(),
  subtotal: money, deliveryCharge: money, total: money,
  stockRestorationStatus: z.enum(['Pending', 'Completed']).optional(), stockRestorationIssue: z.string().optional(),
  items: z.array(z.object({ productId: sourceId, variantId: sourceId.nullish(), name: z.string(),
    variantLabel: z.string().nullish(), image: z.string().nullish(), cartLineId: z.string().nullish(),
    unitPriceRegular: money, unitPriceDiscounted: money, lineTotal: money, quantity: z.number().int().safe().positive() })).min(1),
  statusHistory: z.array(z.object({ status: z.string(), at: nullableDate, changedBy: z.string().nullish() })).default([]),
});

const sourceMovement = z.object({ _id: z.string().min(1), orderId: sourceId, productId: sourceId,
  kind: z.enum(['Reserve', 'Restore', 'Release']), status: z.enum(['Applied', 'Pending', 'Declined']),
  plannedRevision: z.number().int().safe().nonnegative().nullish(), updatedAt: nullableDate });
const productReceipt = z.object({ productId: sourceId, inventoryOperation: z.string().nullish(),
  stockRestorationReceipts: z.array(z.string()).default([]) });

type Source = z.infer<typeof rawOrder>;
type SourceMovement = z.infer<typeof sourceMovement>;
type Receipt = z.infer<typeof productReceipt>;
const heldStates = ['Validating', 'Reserving', 'Aborting'];
const published = (source: Source) => !heldStates.includes(source.checkoutState ?? '') && source.checkoutState !== 'Aborted';
const effectiveActive = (source: Source) => source.isActive ?? source.orderStatus !== 'Cancelled';
const recognizablePublicId = /^[a-f\d]{24}$/i;

export type LegacySalesFixture = { orders: readonly unknown[]; movements?: readonly unknown[]; productReceipts?: readonly unknown[] };
type Result = { id: string; state: 'imported' | 'existing' | 'held' | 'review'; notes: string[] };

async function mark(tx: Scope, source: string, code: string, evidence: Record<string, unknown>, orderId?: string) {
  await tx.db.insert(tx.s.exceptions).values({ source, code, evidence, orderId }).onConflictDoNothing();
}

function ageTotals(rows: Source[]) {
  return rows.reduce((result, row) => ({ orders: result.orders + 1, items: result.items + row.items.length,
    subtotal: result.subtotal + row.subtotal, delivery: result.delivery + row.deliveryCharge, total: result.total + row.total,
    grossVerified: result.grossVerified + (row.paymentStatus === 'Verified' ? row.paymentAmount ?? row.total : 0n),
    rejected: result.rejected + Number(row.paymentStatus === 'Rejected'),
    paidCancelled: result.paidCancelled + Number(row.orderStatus === 'Cancelled' && row.paymentStatus === 'Verified'),
  }), { orders: 0, items: 0, subtotal: 0n, delivery: 0n, total: 0n, grossVerified: 0n, rejected: 0, paidCancelled: 0 });
}

function sameOrder(row: Source, previous: { number: string; total: bigint; subtotal: bigint; delivery: bigint }) {
  return previous.number === row.orderNumber && previous.total === row.total && previous.subtotal === row.subtotal && previous.delivery === row.deliveryCharge;
}

async function importOrder(tx: Scope, row: Source, movements: SourceMovement[], receipts: Receipt[], conflicts: string[]): Promise<Result> {
  const { db, s, t, a } = tx;
  const normalized = normalizeShopReference(row.paymentReference);
  await lockShopReference(tx, normalized);
  const notes = [...conflicts];
  const [owner] = await db.select().from(a).where(and(eq(a.realm, 'customer'), eq(a.publicId, row.customerId)));
  const [existing] = await db.select().from(s.orders).where(eq(s.orders.publicId, row._id));
  const [oldAttempt] = await db.select().from(s.attempts).where(eq(s.attempts.legacyId, row._id));
  if (existing || oldAttempt) {
    const [previousClaim] = existing ? await db.select().from(s.claims).where(eq(s.claims.orderId, existing.id)) : [];
    if (existing && (existing.legacyId !== row._id || existing.owner !== owner?.id || !sameOrder(row, existing)
      || previousClaim?.reference !== row.paymentReference || previousClaim.amount !== (row.paymentAmount ?? null))) {
      await mark(tx, `${row._id}:replay`, 'conflicting_order_replay', { sourceOrder: row._id });
      return { id: row._id, state: 'review', notes: ['conflicting_order_replay'] };
    }
    return { id: row._id, state: 'existing', notes };
  }
  if (!row.createdAt || !row.updatedAt) notes.push('missing_source_timestamps');
  if (!owner) notes.push('missing_customer');
  if (published(row) && (row.subtotal + row.deliveryCharge !== row.total || row.items.reduce((sum, item) => sum + item.lineTotal, 0n) !== row.subtotal))
    notes.push('inconsistent_financial_totals');
  if (!owner || conflicts.length || notes.includes('inconsistent_financial_totals')) {
    await mark(tx, row._id, 'unresolved_import', { notes, status: row.orderStatus, payment: row.paymentStatus,
      totalMinor: row.total.toString(), movements: movements.map((movement) => movement._id) });
    return { id: row._id, state: 'review', notes };
  }
  if (!published(row)) {
    await db.insert(s.attempts).values({ owner: owner.id, key: row.checkoutKey ?? `legacy:${hashToken(normalized)}`,
      fingerprint: row.checkoutFingerprint, quote: row.checkoutQuote, legacyId: row._id,
      state: row.checkoutState === 'Aborted' ? 'Aborted' : 'Held', createdAt: row.createdAt });
    await mark(tx, row._id, 'unpublished_checkout', { checkoutState: row.checkoutState,
      normalized: row.checkoutState === 'Aborted' ? null : normalized,
      movements, receipts, lineIdentities: row.items.map((item) => item.cartLineId ?? null) });
    return { id: row._id, state: 'held', notes: [...notes, 'unpublished_checkout'] };
  }
  const [order] = await db.insert(s.orders).values({ publicId: row._id, legacyId: row._id, owner: owner.id, number: row.orderNumber,
    shippingName: row.shippingName, shippingPhone: row.shippingPhone, shippingAddress: row.shippingAddress,
    shippingDistrict: row.shippingDistrict, notes: row.notes, subtotal: row.subtotal, delivery: row.deliveryCharge, total: row.total,
    status: row.orderStatus, active: effectiveActive(row), restoration: row.stockRestorationStatus,
    restorationIssue: row.stockRestorationIssue, createdAt: row.createdAt ?? null, updatedAt: row.updatedAt ?? null,
  }).returning();
  await db.insert(s.claims).values({ orderId: order.id, reference: row.paymentReference, normalized, method: row.paymentMethod,
    amount: row.paymentAmount, status: row.paymentStatus, active: effectiveActive(row),
    confirmedByCustomer: row.paymentConfirmedByUser, submittedAt: row.createdAt });
  if (row.paymentStatus !== 'Pending Verification') {
    const [author] = row.verifiedBy ? await db.select({ id: a.id }).from(a)
      .where(and(eq(a.realm, 'staff'), eq(a.publicId, row.verifiedBy))) : [];
    if (!author || !row.verifiedAt) notes.push('missing_decision_actor_or_date');
    await db.insert(s.decisions).values({ orderId: order.id, normalized, outcome: row.paymentStatus, operator: author?.id,
      operatorPublicId: row.verifiedBy, decisionAt: row.verifiedAt, reason: row.paymentRejectionReason, imported: true });
  }
  if (row.checkoutKey || row.checkoutFingerprint) {
    await db.insert(s.attempts).values({ owner: owner.id, key: row.checkoutKey ?? `legacy:${hashToken(normalized)}`,
      fingerprint: row.checkoutFingerprint, quote: row.checkoutQuote, legacyId: row._id,
      state: 'Committed', orderId: order.id, createdAt: row.createdAt });
  }
  for (const [position, event] of row.statusHistory.entries()) {
    const [staff] = event.changedBy && recognizablePublicId.test(event.changedBy)
      ? await db.select({ id: a.id }).from(a).where(and(eq(a.realm, 'staff'), eq(a.publicId, event.changedBy))) : [];
    await db.insert(s.history).values({ orderId: order.id, position, status: event.status,
      actor: event.changedBy === 'customer' ? owner.id : staff?.id, actorLabel: event.changedBy, at: event.at });
  }
  const unresolved: number[] = [];
  for (const [position, item] of row.items.entries()) {
    const [product] = await db.select().from(t.products).where(eq(t.products.publicId, item.productId));
    const skus = product ? await db.select().from(t.skus).where(eq(t.skus.productId, product.id)) : [];
    const candidates = skus.filter((sku) => item.variantId ? sku.variantId === item.variantId
      : item.variantLabel ? !!sku.variantId && (sku.label === item.variantLabel || sku.previousLabels.includes(item.variantLabel))
        : sku.variantId === null && !product?.hasVariants);
    const sku = candidates.length === 1 ? candidates[0] : undefined;
    const [line] = await db.insert(s.lines).values({ orderId: order.id, position, productId: product?.id, skuId: sku?.id,
      productPublicId: item.productId, variantPublicId: item.variantId, name: item.name, image: item.image,
      variantLabel: item.variantLabel, cartLineId: item.cartLineId, quantity: item.quantity,
      regular: item.unitPriceRegular, selling: item.unitPriceDiscounted, total: item.lineTotal, legacy: true }).returning();
    const marker = (kind: SourceMovement['kind']) => `${row._id}:${kind}:${position}`;
    const sourceFor = (kind: SourceMovement['kind']) => {
      const key = marker(kind);
      const markers = movements.filter((movement) => movement._id === key);
      if (markers.some((movement) => movement.productId !== item.productId || movement.kind !== kind)
        || new Set(markers.map((movement) => movement.status)).size > 1) {
        notes.push(`conflicting_stock_marker:${position}`);
        return undefined;
      }
      const report = markers[0];
      const productReceipts = receipts.filter((receipt) => receipt.productId === item.productId);
      const documented = productReceipts.some((receipt) => receipt.inventoryOperation === key ||
        (kind === 'Restore' && receipt.stockRestorationReceipts.includes(`${row._id}:${position}`)));
      if (report?.status === 'Declined' && documented) {
        notes.push(`conflicting_stock_marker:${position}`);
        return undefined;
      }
      return report?.status === 'Applied' || documented ? { key, report } : undefined;
    };
    const deducted = sourceFor('Reserve');
    const credited = sourceFor('Restore');
    const released = sourceFor('Release');
    if (!sku || !deducted || released) {
      unresolved.push(position);
      if (!sku) notes.push(`missing_or_ambiguous_sku:${position}`);
      continue;
    }
    await db.insert(s.movements).values({ skuId: sku.id, key: deducted.key, kind: 'LegacyDeduction', delta: -line.quantity,
      orderId: order.id, lineId: line.id, source: deducted.key, reason: 'Source deduction included in opening stock',
      revision: deducted.report?.plannedRevision, occurredAt: deducted.report?.updatedAt });
    if (credited) await db.insert(s.movements).values({ skuId: sku.id, key: credited.key, kind: 'LegacyRestoration', delta: line.quantity,
      orderId: order.id, lineId: line.id, source: credited.key, reason: 'Source credit included in opening stock',
      revision: credited.report?.plannedRevision, occurredAt: credited.report?.updatedAt });
    if (!credited && order.restoration === 'Completed') unresolved.push(position);
  }
  if (unresolved.length) {
    notes.push('unresolved_original_inventory');
    if (order.restoration === 'Pending' && !order.restorationIssue) await db.update(s.orders)
      .set({ restorationIssue: 'Original inventory evidence requires review' }).where(eq(s.orders.id, order.id));
  }
  if (notes.length || row.checkoutState === 'Committed') {
    if (row.checkoutState === 'Committed') notes.push('published_source_checkout_cart_cleanup_requires_review');
    await mark(tx, row._id, 'historical_order_evidence', { notes, unresolved, movements, receipts,
      checkoutState: row.checkoutState, stockRestorationStatus: row.stockRestorationStatus }, order.id);
  }
  return { id: row._id, state: 'imported', notes };
}

/** Source balances already include applied receipts. Conversion never writes to stock_balances. */
export async function importSalesFixture(repository: CommerceRepository, fixture: LegacySalesFixture) {
  const results: Result[] = [];
  const rows: Source[] = [];
  for (const raw of fixture.orders) {
    const id = (raw as { _id?: string } | null)?._id;
    try { rows.push(rawOrder.parse(raw)); } catch {
      const safeId = typeof id === 'string' && recognizablePublicId.test(id) ? id.toLowerCase() : undefined;
      results.push({ id: safeId ?? 'unknown', state: 'review', notes: ['invalid_source_order'] });
      if (safeId) await repository.transact((tx) => mark(tx, `${safeId}:invalid`, 'invalid_source_order', {}));
    }
  }
  const invalidMovements: number[] = [];
  const movements = (fixture.movements ?? []).flatMap((raw, index) => {
    const parsed = sourceMovement.safeParse(raw);
    if (parsed.success) return [parsed.data];
    invalidMovements.push(index);
    return [];
  });
  const invalidReceipts: number[] = [];
  const receipts = (fixture.productReceipts ?? []).flatMap((raw, index) => {
    const parsed = productReceipt.safeParse(raw);
    if (parsed.success) return [parsed.data];
    invalidReceipts.push(index);
    return [];
  });
  const count = (values: string[]) => values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map<string, number>());
  const ids = count(rows.map((row) => row._id));
  const numbers = count(rows.filter(published).map((row) => row.orderNumber));
  const active = count(rows.filter((row) => row.checkoutState !== 'Aborted' && effectiveActive(row)).map((row) => normalizeShopReference(row.paymentReference)));
  const verified = count(rows.filter((row) => published(row) && row.paymentStatus === 'Verified').map((row) => normalizeShopReference(row.paymentReference)));
  for (const row of rows) {
    const reference = normalizeShopReference(row.paymentReference);
    const associated = movements.filter((move) => move.orderId === row._id);
    const products = receipts.filter((receipt) => row.items.some((line) => line.productId === receipt.productId));
    const conflicts: string[] = [];
    if ((ids.get(row._id) ?? 0) > 1) conflicts.push('duplicate_source_id');
    if (published(row) && (numbers.get(row.orderNumber) ?? 0) > 1) conflicts.push('duplicate_order_number');
    if ((effectiveActive(row) && (active.get(reference) ?? 0) > 1) || (row.paymentStatus === 'Verified' && (verified.get(reference) ?? 0) > 1))
      conflicts.push('duplicate_payment_evidence');
    try {
      results.push(await repository.transact(async (tx) => {
        await tx.db.execute(sql`select pg_advisory_xact_lock(hashtext(${tx.t.schema.schemaName}), 30904)`);
        return importOrder(tx, row, associated, products, conflicts);
      }));
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause;
      if (cause?.code !== '23505' && cause?.code !== '23514') throw error;
      const code = cause.code === '23505' ? 'existing_key_or_payment_conflict' : 'invalid_relational_evidence';
      await repository.transact((tx) => mark(tx, row._id, code, { checkoutState: row.checkoutState, movements: associated }));
      results.push({ id: row._id, state: 'review', notes: [code] });
    }
  }
  const orphans = movements.filter((move) => !ids.has(move.orderId)).map(({ _id }) => _id);
  return { results, sourceTotals: ageTotals(rows.filter(published)), invalidMovements, invalidReceipts, orphans };
}

export async function reconcileSales(repository: CommerceRepository, staff: CommerceSession) {
  return repository.read(async (tx) => {
    await accountFor(tx, staff, 'staff');
    const { db, s, t } = tx;
    const [totals] = await db.select({ orders: sql<number>`count(*)::int`, subtotal: sql<string>`coalesce(sum(${s.orders.subtotal}),0)::text`,
      delivery: sql<string>`coalesce(sum(${s.orders.delivery}),0)::text`, total: sql<string>`coalesce(sum(${s.orders.total}),0)::text`,
      grossVerified: sql<string>`coalesce(sum(coalesce(${s.claims.amount},${s.orders.total})) filter (where ${s.claims.status} = 'Verified'),0)::text`,
      rejected: sql<number>`count(*) filter (where ${s.claims.status} = 'Rejected')::int`,
      paidCancelled: sql<number>`count(*) filter (where ${s.claims.status} = 'Verified' and ${s.orders.status} = 'Cancelled')::int`,
    }).from(s.orders).innerJoin(s.claims, eq(s.claims.orderId, s.orders.id));
    const balances = await db.select({ sku: t.balances.skuId, onHand: t.balances.onHand,
      expected: sql<string | null>`sum(${s.movements.delta}) filter (where ${s.movements.after} is not null)::text`,
    }).from(t.balances).leftJoin(s.movements, eq(s.movements.skuId, t.balances.skuId)).groupBy(t.balances.skuId, t.balances.onHand);
    return { ...totals, items: await db.$count(s.lines), balances,
      mismatches: balances.filter(({ expected, onHand }) => expected !== String(onHand)),
      movements: await db.$count(s.movements), unresolved: await db.$count(s.exceptions),
      pendingRestorations: await db.$count(s.orders, eq(s.orders.restoration, 'Pending')),
      completedRestorations: await db.$count(s.orders, eq(s.orders.restoration, 'Completed')),
      heldAttempts: await db.$count(s.attempts, eq(s.attempts.state, 'Held')) };
  });
}

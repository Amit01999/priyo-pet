import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { ERROR_CODES } from '../../../config/constants.js';
import { Conflict } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { maxQuantity } from '../commerce/schema.js';
import type { SalesTables } from './schema.js';

type Movement = SalesTables['movements']['$inferInsert'];
type Effect = Omit<Movement, 'kind' | 'delta' | 'before' | 'after'> & (
  | { kind: 'Adjustment'; absolute: number }
  | { kind: 'Deduction' | 'Restoration'; delta: number }
);

export async function recordOpening(tx: Scope, skuId: string, amount: number, origin: string, at: Date | null, revision = 0) {
  await tx.db.insert(tx.s.movements).values({ skuId, key: 'opening', kind: 'Opening', delta: amount,
    before: 0, after: amount, reason: origin, revision, occurredAt: at });
}

/** The caller holds the product write fence and owns the surrounding transaction. */
export async function writeStockEffect(tx: Scope, effect: Effect) {
  const { db, t, s } = tx;
  const [balance] = await db.select().from(t.balances).where(eq(t.balances.skuId, effect.skuId)).for('update');
  if (!balance) throw Conflict('Inventory target is unavailable', ERROR_CODES.OUT_OF_STOCK);
  const [previous] = await db.select().from(s.movements)
    .where(and(eq(s.movements.skuId, effect.skuId), eq(s.movements.key, effect.key)));
  if (previous) {
    const same = previous.kind === effect.kind && previous.orderId === (effect.orderId ?? null)
      && previous.lineId === (effect.lineId ?? null) && previous.actor === (effect.actor ?? null)
      && (effect.kind === 'Adjustment' ? previous.after === effect.absolute : previous.delta === effect.delta);
    if (!same) throw Conflict('Inventory operation details have changed', ERROR_CODES.WORKFLOW_CONFLICT);
    return false;
  }
  if (effect.kind === 'Restoration') {
    const line = effect.lineId;
    if (!line) throw new Error('Restoration requires an order line');
    const [deduction] = await db.select().from(s.movements)
      .where(and(eq(s.movements.lineId, line), inArray(s.movements.kind, ['Deduction', 'LegacyDeduction'])));
    if (!deduction || deduction.skuId !== effect.skuId || deduction.orderId !== effect.orderId || effect.delta !== -deduction.delta)
      throw Conflict('Stock deduction evidence requires review', ERROR_CODES.WORKFLOW_CONFLICT);
  }
  const next = effect.kind === 'Adjustment' ? BigInt(effect.absolute) : BigInt(balance.onHand) + BigInt(effect.delta);
  if (next < 0n || next > BigInt(maxQuantity))
    throw Conflict('Stock is no longer available for this quantity', ERROR_CODES.OUT_OF_STOCK);
  const after = Number(next);
  const delta = after - balance.onHand;
  if (!delta) return false;
  const at = effect.occurredAt ?? new Date();
  await db.update(t.balances).set({ onHand: after, updatedAt: at }).where(eq(t.balances.skuId, effect.skuId));
  await db.insert(s.movements).values({ ...effect, delta, before: balance.onHand, after, occurredAt: at });
  return true;
}

export async function lockStockProducts({ db, t }: Scope, ids: readonly string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await db.select({ id: t.products.id, revision: t.products.inventoryRevision }).from(t.products)
    .where(inArray(t.products.id, [...new Set(ids)])).orderBy(asc(t.products.id)).for('update');
  return new Map(rows.map((row) => [row.id, row.revision]));
}

export async function advanceStockProducts({ db, t }: Scope, ids: readonly string[], at: Date) {
  if (ids.length) await db.update(t.products).set({ inventoryRevision: sql`${t.products.inventoryRevision} + 1`, updatedAt: at })
    .where(inArray(t.products.id, [...new Set(ids)]));
}

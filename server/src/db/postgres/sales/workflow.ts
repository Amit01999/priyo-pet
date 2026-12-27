import { and, desc, eq, inArray } from 'drizzle-orm';
import { ERROR_CODES, type OrderStatus } from '../../../config/constants.js';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { canCustomerCancelOrder, canRejectOrderPayment, canVerifyOrderPayment, orderStatusActions } from '../../../domain/paymentWorkflow.js';
import { rejectOrderPaymentSchema, updateOrderStatusSchema } from '../../../validators/order.validators.js';
import { accountFor, commerceWrite, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import { readOrder, type Order } from './reads.js';
import { orderPublicId } from './recovery.js';
import { advanceStockProducts, lockStockProducts, writeStockEffect } from './stock.js';

type Operation = { action: 'verify' } | { action: 'reject'; reason: string } | { action: 'status'; status: OrderStatus } | { action: 'customerCancel' };

async function restore(tx: Scope, order: Order, actor: CommerceSession, at: Date) {
  const { db, s } = tx;
  const items = await db.select().from(s.lines).where(eq(s.lines.orderId, order.id));
  const effects = await db.select().from(s.movements).where(eq(s.movements.orderId, order.id));
  const restored = new Set(effects.filter((row) => row.kind === 'Restoration' || row.kind === 'LegacyRestoration').map((row) => row.lineId));
  const deductions = new Map(effects.filter((row) => row.kind === 'Deduction' || row.kind === 'LegacyDeduction').map((row) => [row.lineId, row]));
  const pending = items.filter((line) => !restored.has(line.id));
  const eligible = pending.filter((line) => line.skuId && line.productId && deductions.get(line.id)?.delta === -line.quantity);
  if (eligible.length !== pending.length || !items.length)
    throw Conflict('Stock restoration requires reconciliation of original deductions', ERROR_CODES.WORKFLOW_CONFLICT);
  const versions = await lockStockProducts(tx, eligible.map((line) => line.productId!));
  for (const line of eligible.sort((a, b) => a.skuId!.localeCompare(b.skuId!))) {
    await writeStockEffect(tx, { skuId: line.skuId!, key: `restore:${line.id}`, kind: 'Restoration', delta: line.quantity,
      orderId: order.id, lineId: line.id, actor: actor.accountId, occurredAt: at,
      revision: (versions.get(line.productId!) ?? 0) + 1, reason: 'Order cancelled or payment rejected' });
  }
  await advanceStockProducts(tx, eligible.map((line) => line.productId!), at);
}

export function commerceOrderWorkflow(repository: CommerceRepository) {
  async function mutate(actor: CommerceSession, publicOrderId: string, op: Operation) {
    const owner = op.action === 'customerCancel';
    return commerceWrite(repository, async (tx) => {
      const account = await accountFor(tx, actor, owner ? 'customer' : 'staff', true);
      const { db, s } = tx;
      const [order] = await db.select().from(s.orders).where(and(eq(s.orders.publicId, orderPublicId(publicOrderId)),
        owner ? eq(s.orders.owner, account.id) : undefined)).for('update');
      if (!order) throw NotFound('Order not found');
      const [claim] = await db.select().from(s.claims).where(eq(s.claims.orderId, order.id));
      if (!claim) throw NotFound('Order payment not found');
      const state = { orderStatus: order.status, paymentStatus: claim.status, isActive: order.active };
      const at = new Date();
      const [last] = await db.select().from(s.history).where(eq(s.history.orderId, order.id)).orderBy(desc(s.history.position)).limit(1);
      const cancellation = owner || (op.action === 'status' && op.status === 'Cancelled');
      // Imported completed effects are final. Pending restitution can only use identified deductions.
      if (order.status === 'Cancelled' && (cancellation || (op.action === 'reject' && claim.status === 'Rejected'))) {
        if (owner && (last?.status !== 'Cancelled' || last.actorLabel !== 'customer'))
          throw Conflict('Only your pending order can be cancelled', ERROR_CODES.WORKFLOW_CONFLICT);
        if (order.restoration === 'Pending') {
          await restore(tx, order, actor, at);
          await db.update(s.orders).set({ restoration: 'Completed', restorationIssue: null, updatedAt: at }).where(eq(s.orders.id, order.id));
        }
        if (op.action === 'reject' && order.restoration !== 'Pending')
          throw Conflict('Order payment is no longer awaiting verification', ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
        return readOrder(tx, { uuid: order.id });
      }

      let next: OrderStatus;
      if (op.action === 'verify' || op.action === 'reject') {
        if (claim.status !== 'Pending Verification')
          throw Conflict('Order payment is no longer awaiting verification', ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
        const verify = op.action === 'verify';
        if (!(verify ? canVerifyOrderPayment(state) : canRejectOrderPayment(state)))
          throw BadRequest(verify ? 'This order is no longer eligible for payment approval' : 'This order is no longer eligible for payment rejection');
        const outcome = verify ? 'Verified' : 'Rejected';
        const [decision] = await db.insert(s.decisions).values({ orderId: order.id, normalized: claim.normalized,
          outcome, operator: account.id, operatorPublicId: account.publicId, decisionAt: at, reason: op.action === 'reject' ? op.reason : null,
        }).onConflictDoNothing().returning({ id: s.decisions.id });
        if (!decision) throw Conflict('This bKash reference is already verified for a shop order.', ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE);
        await db.update(s.claims).set({ status: outcome }).where(eq(s.claims.orderId, order.id));
        await db.insert(s.intents).values({ orderId: order.id, event: verify ? 'Payment verified' : 'Payment rejected', createdAt: at });
        next = verify ? 'Approved' : 'Cancelled';
      } else if (op.action === 'customerCancel') {
        if (!canCustomerCancelOrder(state)) throw Conflict('Only your pending order can be cancelled', ERROR_CODES.WORKFLOW_CONFLICT);
        next = 'Cancelled';
      } else {
        next = op.status;
        if (!orderStatusActions(state).includes(next))
          throw BadRequest(`Cannot move an order from ${order.status} to ${next} with its current payment status`);
      }
      if (next === 'Cancelled') {
        await restore(tx, order, actor, at);
        await db.update(s.claims).set({ active: false }).where(eq(s.claims.orderId, order.id));
      }
      await db.update(s.orders).set({ status: next, active: next !== 'Cancelled', updatedAt: at,
        restoration: next === 'Cancelled' ? 'Completed' : order.restoration }).where(eq(s.orders.id, order.id));
      if (next !== order.status) await db.insert(s.history).values({ orderId: order.id, position: (last?.position ?? -1) + 1,
        status: next, actor: account.id, actorLabel: owner ? 'customer' : account.publicId, at });
      return readOrder(tx, { uuid: order.id, owner: owner ? account.id : undefined });
    });
  }

  return {
    verify: (staff: CommerceSession, id: string) => mutate(staff, id, { action: 'verify' }),
    reject: (staff: CommerceSession, id: string, input: unknown) => mutate(staff, id, { action: 'reject', reason: rejectOrderPaymentSchema.parse(input).reason ?? '' }),
    status: (staff: CommerceSession, id: string, input: unknown) => mutate(staff, id, { action: 'status', status: updateOrderStatusSchema.parse(input).orderStatus }),
    cancel: (owner: CommerceSession, id: string) => mutate(owner, id, { action: 'customerCancel' }),
    recovery: (staff: CommerceSession) => repository.read(async (tx) => {
      await accountFor(tx, staff, 'staff');
      return { attempts: await tx.db.select({ id: tx.s.attempts.legacyId, state: tx.s.attempts.state }).from(tx.s.attempts)
        .where(inArray(tx.s.attempts.state, ['Held', 'Aborted'])).limit(100),
      unresolved: await tx.db.select({ source: tx.s.exceptions.source, code: tx.s.exceptions.code }).from(tx.s.exceptions).limit(100) };
    }),
  };
}

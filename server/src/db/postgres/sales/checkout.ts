import { and, eq, sql } from 'drizzle-orm';
import { ERROR_CODES } from '../../../config/constants.js';
import { Conflict, NotFound } from '../../../errors/httpErrors.js';
import { hashToken } from '../../../utils/tokens.js';
import { checkoutSchema } from '../../../validators/order.validators.js';
import { commerceCart } from '../commerce/cart.js';
import { accountFor, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import { maxMinor } from '../commerce/schema.js';
import { makePublicId } from '../identity/tokens.js';
import { normalizePostgresError } from '../errors.js';
import { readOrder } from './reads.js';
import { advanceStockProducts, writeStockEffect } from './stock.js';
import { hasPendingCheckout, orderPublicId, unavailableAttempt } from './recovery.js';

export const normalizeShopReference = (reference: string) => reference.trim().toUpperCase();

export async function lockShopReference(tx: Scope, normalized: string) {
  await tx.db.execute(sql`select pg_advisory_xact_lock(hashtext(${tx.t.schema.schemaName + ':' + normalized}), 30905)`);
}

async function findAttempt(tx: Scope, owner: CommerceSession, key: string) {
  const { attempts } = tx.s;
  const [option] = await tx.db.select().from(attempts).where(and(eq(attempts.owner, owner.accountId), eq(attempts.key, key)));
  return option;
}

function isUncertain(error: unknown) {
  const cause = (error as { cause?: unknown } | null)?.cause ?? error;
  return normalizePostgresError(cause) === 'connection'
    || (cause instanceof Error && /connection terminated|connection closed|query read timeout|broken pipe/i.test(cause.message));
}

export function commerceCheckout(repository: CommerceRepository) {
  const cart = commerceCart(repository);
  return {
    async submit(owner: CommerceSession, raw: unknown) {
      const input = checkoutSchema.parse(raw);
      const normalized = normalizeShopReference(input.paymentReference);
      const key = input.checkoutKey ?? `legacy:${hashToken(normalized)}`;
      const fingerprint = hashToken(JSON.stringify([input.shippingName, input.shippingPhone, input.shippingAddress,
        input.shippingDistrict, input.notes ?? '', normalized, input.paymentConfirmedByUser, input.quote ?? null]));

      async function replay(tx: Scope) {
        const previous = await findAttempt(tx, owner, key);
        if (previous && previous.fingerprint !== fingerprint) {
          if (!previous.fingerprint && previous.state !== 'Committed') throw unavailableAttempt(previous.state);
          throw Conflict('This checkout request was already used with different details', ERROR_CODES.CHECKOUT_CONFLICT);
        }
        if (previous?.orderId) return { result: await readOrder(tx, { uuid: previous.orderId, owner: owner.accountId }) };
        if (previous && previous.state !== 'Committed') throw unavailableAttempt(previous.state);
        const [held] = await tx.db.select({ id: tx.s.attempts.id }).from(tx.s.attempts)
          .where(and(eq(tx.s.attempts.owner, owner.accountId), eq(tx.s.attempts.state, 'Held'))).limit(1);
        if (held) throw unavailableAttempt('Held');
        return undefined;
      }

      try {
        return await cart.withCheckoutCart(owner, async ({ tx, snapshot, consume }) => {
          const { s, db } = tx;
          if (input.quote !== undefined && input.quote !== snapshot.view.quote)
            throw Conflict('Your cart, prices or delivery charge changed. Review the updated total.', ERROR_CODES.CHECKOUT_QUOTE_CHANGED);
          const items = snapshot.view.items;
          if (!items.length) throw Conflict('Your cart is empty', ERROR_CODES.CART_EMPTY);
          if (items.some((item) => !item.isAvailable))
            throw Conflict('One or more items are unavailable or have insufficient stock', ERROR_CODES.OUT_OF_STOCK);
          await lockShopReference(tx, normalized);
          const [heldReference] = await db.select({ id: s.attempts.id }).from(s.attempts)
            .innerJoin(s.exceptions, eq(s.exceptions.source, s.attempts.legacyId))
            .where(and(eq(s.attempts.state, 'Held'), sql`${s.exceptions.evidence}->>'normalized' = ${normalized}`)).limit(1);
          if (heldReference) throw Conflict('This bKash reference is already held for checkout review.', ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE);
          const at = new Date();
          const customer = await accountFor(tx, owner, 'customer');
          const id = makePublicId();
          const number = `PP-${at.toISOString().slice(0, 10).replaceAll('-', '')}-${id.slice(-10).toUpperCase()}`;
          const [order] = await db.insert(s.orders).values({ publicId: id, number, owner: owner.accountId,
            customerName: customer.name, customerEmail: customer.email, customerPhone: customer.phone,
            shippingName: input.shippingName, shippingPhone: input.shippingPhone, shippingAddress: input.shippingAddress,
            shippingDistrict: input.shippingDistrict, notes: input.notes ?? '',
            subtotal: snapshot.subtotalMinor, delivery: snapshot.deliveryMinor, total: snapshot.totalMinor, createdAt: at, updatedAt: at,
          }).returning();
          const [claim] = await db.insert(s.claims).values({ orderId: order.id, method: 'bKash', reference: input.paymentReference,
            normalized, confirmedByCustomer: true, amount: order.total, status: 'Pending Verification', active: true, submittedAt: at,
          }).onConflictDoNothing().returning({ orderId: s.claims.orderId });
          if (!claim) throw Conflict('This bKash reference is already in use on an active order or checkout.', ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE);

          const lines = await db.insert(s.lines).values(snapshot.targets.map((target, position) => {
            const item = items[position];
            const regular = target.regularMinor!;
            const selling = target.sellingMinor!;
            const quantity = BigInt(item.quantity);
            const discount = regular > selling ? (regular - selling) * quantity : 0n;
            if (discount > maxMinor)
              throw Conflict('The line totals exceed supported monetary precision', ERROR_CODES.CHECKOUT_QUOTE_CHANGED);
            return { orderId: order.id, position, productId: target.productId, skuId: target.skuId,
              productPublicId: item.productId, variantPublicId: item.variantId, name: item.name, image: item.image,
              variantLabel: item.variantLabel, attributes: target.attributes, unit: 'unit', cartLineId: target.lineId,
              quantity: item.quantity, regular, selling, total: selling * quantity, discount };
          })).returning();
          const inventory = new Map(snapshot.targets.map((target) => [target.skuId, target.inventoryRevision + 1]));
          for (const line of [...lines].sort((a, b) => a.skuId!.localeCompare(b.skuId!))) {
            const sku = line.skuId!;
            await writeStockEffect(tx, { skuId: sku, key: `deduct:${line.id}`, kind: 'Deduction', delta: -line.quantity,
              actor: owner.accountId, orderId: order.id, lineId: line.id, revision: inventory.get(sku),
              reason: 'Checkout publication', occurredAt: at });
          }
          await advanceStockProducts(tx, snapshot.targets.map((target) => target.productId), at);
          await consume(snapshot.targets.map(({ lineId, quantity }) => ({ lineId, quantity })));
          await db.insert(s.history).values({ orderId: order.id, position: 0, status: 'Pending', actor: owner.accountId, actorLabel: 'customer', at });
          await db.insert(s.intents).values({ orderId: order.id, event: 'Order received', createdAt: at });
          await db.insert(s.attempts).values({ owner: owner.accountId, key, fingerprint, quote: snapshot.view.quote,
            state: 'Committed', orderId: order.id, createdAt: at });
          return readOrder(tx, { uuid: order.id, owner: owner.accountId });
        }, replay);
      } catch (error) {
        if (!isUncertain(error)) throw error;
        // A fresh read answers only whether the first transaction committed. Never run its writes here.
        let previous;
        try {
          previous = await repository.read(async (tx) => {
            await accountFor(tx, owner, 'customer');
            return replay(tx);
          });
        } catch (readError) {
          if (!isUncertain(readError)) throw readError;
        }
        if (previous) return previous.result;
        throw Conflict('Checkout result is not yet known. Retry with the same checkout key.', ERROR_CODES.CHECKOUT_IN_PROGRESS);
      }
    },
    recover: (owner: CommerceSession, key?: string) => repository.read(async (tx) => {
      await accountFor(tx, owner, 'customer');
      if (key === undefined) {
        // A native uncommitted transaction is never visible. A legacy hold remains fenced
        // for reconciliation, and keyless requests must never select an old purchase.
        if (await hasPendingCheckout(tx, owner.accountId)) throw unavailableAttempt('Held');
        throw NotFound('Checkout attempt not found');
      }
      const previous = await findAttempt(tx, owner, key);
      if (previous?.orderId) return readOrder(tx, { uuid: previous.orderId, owner: owner.accountId });
      if (previous && previous.state !== 'Committed') throw unavailableAttempt(previous.state);
      throw NotFound('Checkout attempt not found');
    }),
    recoverForStaff: (staff: CommerceSession, id: string) => repository.read(async (tx) => {
      await accountFor(tx, staff, 'staff');
      const key = orderPublicId(id, 'Checkout attempt not found');
      const { db, s } = tx;
      const [attempt, other] = await db.select({ orderId: s.attempts.orderId, state: s.attempts.state }).from(s.attempts)
        .leftJoin(s.orders, eq(s.orders.id, s.attempts.orderId)).where(sql`${s.attempts.legacyId} = ${key} OR ${s.orders.publicId} = ${key}`).limit(2);
      if (other) throw unavailableAttempt('Held');
      if (attempt?.state === 'Committed' && attempt.orderId) return readOrder(tx, { uuid: attempt.orderId });
      if (attempt && attempt.state !== 'Committed') throw unavailableAttempt(attempt.state);
      throw NotFound('Checkout attempt not found');
    }),
  };
}

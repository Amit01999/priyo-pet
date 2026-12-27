import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { Order, type OrderDoc } from '../models/Order.model.js';
import { Customer, type CustomerDoc } from '../models/Customer.model.js';
import { StockMovement } from '../models/StockMovement.model.js';
import { Conflict, NotFound } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { getCartView, consumePurchasedCartItems } from './cart.service.js';
import { applyStockMovement } from './stockMovement.service.js';
import { notifyAfterCommit } from '../notifications/afterCommit.js';
import * as shopNotifications from '../notifications/shopNotifications.js';

export interface CheckoutInput {
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingDistrict: string;
  notes?: string;
  paymentReference: string;
  paymentConfirmedByUser: true;
  checkoutKey?: string;
  quote?: string;
}

const internalFields = '+checkoutKey +checkoutFingerprint +checkoutQuote +items.cartLineId';
const digest = (values: unknown) => createHash('sha256').update(JSON.stringify(values)).digest('hex');

export async function checkout(customerId: string, input: CheckoutInput): Promise<OrderDoc> {
  // Older storefront clients relied on their payment reference and omitted a request key.
  const reference = input.paymentReference.toUpperCase();
  const checkoutKey = input.checkoutKey ?? `legacy:${digest(reference)}`;
  const checkoutFingerprint = digest([
    input.shippingName, input.shippingPhone, input.shippingAddress, input.shippingDistrict,
    input.notes ?? '', reference, input.paymentConfirmedByUser, input.quote ?? null,
  ]);
  const identity = { customerId, checkoutKey };
  const findPrevious = () => Order.findOne(identity).select(internalFields).lean<OrderDoc>();
  const previous = await findPrevious();
  if (previous) return replay(previous, checkoutFingerprint);
  const findInProgress = () => Order.exists({ customerId, checkoutInProgress: true });
  const active = await findInProgress();
  if (active) {
    const original = await findPrevious();
    if (original) return replay(original, checkoutFingerprint);
    throw checkoutInProgress();
  }

  const cart = await getCartView(customerId);
  const concurrentlyCreated = await findPrevious();
  if (concurrentlyCreated) return replay(concurrentlyCreated, checkoutFingerprint);
  if (input.quote !== undefined && input.quote !== cart.quote) {
    throw Conflict('Your cart, prices or delivery charge changed. Review the updated total.', ERROR_CODES.CHECKOUT_QUOTE_CHANGED);
  }
  if (!cart.items.length) throw Conflict('Your cart is empty', ERROR_CODES.CART_EMPTY);
  const unavailable = cart.items.filter(item => !item.isAvailable || !Number.isSafeInteger(item.quantity) || item.quantity < 1 ||
    !Number.isFinite(item.priceRegular) || !Number.isFinite(item.priceDiscounted) || item.priceRegular < 0 || item.priceDiscounted < 0);
  if (unavailable.length) {
    throw Conflict(`${unavailable.map(item => item.name).join(', ')}: unavailable item or insufficient stock`, ERROR_CODES.OUT_OF_STOCK);
  }
  if (!Number.isFinite(cart.total) || !Number.isFinite(cart.deliveryCharge) || cart.deliveryCharge < 0) {
    throw Conflict('The total cannot be calculated. Review your cart.', ERROR_CODES.CHECKOUT_QUOTE_CHANGED);
  }

  const _id = new Types.ObjectId();
  const orderNumber = `PP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${_id.toString().slice(-10).toUpperCase()}`;
  try {
    await Order.create({
      _id, orderNumber, ...identity, checkoutFingerprint, checkoutQuote: cart.quote, checkoutState: 'Validating', checkoutInProgress: true,
      items: cart.items.map(item => ({
        productId: item.productId, variantId: item.variantId, cartLineId: item.lineId,
        name: item.name, image: item.image, variantLabel: item.variantLabel,
        unitPriceRegular: item.priceRegular, unitPriceDiscounted: item.priceDiscounted,
        quantity: item.quantity, lineTotal: item.lineTotal,
      })),
      shippingName: input.shippingName, shippingPhone: input.shippingPhone,
      shippingAddress: input.shippingAddress, shippingDistrict: input.shippingDistrict, notes: input.notes ?? '',
      subtotal: cart.subtotal, deliveryCharge: cart.deliveryCharge, total: cart.total,
      orderStatus: 'Pending', paymentMethod: 'bKash', paymentAmount: cart.total,
      paymentReference: input.paymentReference, paymentConfirmedByUser: input.paymentConfirmedByUser,
      paymentStatus: 'Pending Verification', isActive: true,
    });
  } catch (error) {
    const duplicate = error as { code?: number; keyPattern?: Record<string, number> };
    if (duplicate.code !== 11000) throw error;
    const original = await findPrevious();
    if (original) return replay(original, checkoutFingerprint);
    if (duplicate.keyPattern?.checkoutInProgress || await findInProgress()) throw checkoutInProgress();
    if (duplicate.keyPattern?.paymentReference) {
      throw Conflict('This bKash reference is already in use on an active order or checkout.', ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE);
    }
    throw error;
  }
  return resumeCheckout({ _id });
}

function checkoutInProgress() {
  return Conflict('An earlier checkout is still being completed. Resume it before starting another.', ERROR_CODES.CHECKOUT_IN_PROGRESS);
}

function replay(order: OrderDoc, fingerprint: string) {
  if (order.checkoutFingerprint !== fingerprint) {
    throw Conflict('This checkout request was already used with different details.', ERROR_CODES.CHECKOUT_CONFLICT);
  }
  return resumeCheckout({ _id: order._id, customerId: String(order.customerId) });
}

/** Customer recovery is always owner-scoped. Staff can resume one identified attempt. */
export async function resumeCheckout(identity: { _id?: Types.ObjectId; customerId?: string; checkoutKey?: string }): Promise<OrderDoc> {
  let filter = identity._id || identity.checkoutKey ? identity : { ...identity, checkoutInProgress: true };
  for (;;) {
    const order = await Order.findOne(filter).select(internalFields).lean<OrderDoc>();
    if (!order?.checkoutState) throw NotFound('Checkout attempt not found');
    const _id = order._id;
    filter = { _id, customerId: String(order.customerId) };
    if (order.checkoutState === 'Completed') return Order.findById(_id).lean<OrderDoc>().orFail();
    if (order.checkoutState === 'Aborted') throw Conflict(order.checkoutFailure ?? 'Checkout could not reserve stock', ERROR_CODES.OUT_OF_STOCK);
    if (order.checkoutState === 'Validating') {
      // Compare again while this attempt owns the per-customer claim. A request that
      // read the cart before a different checkout completed cannot buy that snapshot.
      const cart = await getCartView(String(order.customerId));
      const state = cart.quote === order.checkoutQuote ? { checkoutState: 'Reserving' } : {
        checkoutState: 'Aborted', isActive: false, checkoutInProgress: false,
        checkoutFailure: 'The cart or prices changed. Review the updated total.',
      };
      await Order.updateOne({ _id, checkoutState: 'Validating' }, { $set: state });
      continue;
    }
    if (order.checkoutState === 'Reserving') {
      let failure: string | undefined;
      for (const [index, item] of order.items.entries()) {
        const issue = await applyStockMovement(_id, index, 'Reserve', item);
        if (issue) {
          failure = `${item.name}: ${issue}. Review your cart before trying again.`;
          break;
        }
      }
      if (failure) {
        await Order.updateOne({ _id, checkoutState: 'Reserving' }, {
          $set: { checkoutState: 'Aborting', checkoutFailure: failure },
        });
        continue;
      }
      const committed = await Order.findOneAndUpdate({ _id, checkoutState: 'Reserving' }, {
        $set: { checkoutState: 'Committed', statusHistory: [{ status: 'Pending', at: new Date(), changedBy: 'customer' }] },
      }, { new: true }).lean<OrderDoc>();
      if (committed) {
        // Another request can finish cart cleanup during notification. Only this write's winner sends it.
        await notifyAfterCommit('order received', String(_id), async () => {
          const customer = await Customer.findById(committed.customerId).lean<CustomerDoc>();
          if (customer) await shopNotifications.sendOrderReceived(committed, customer);
        });
      }
      continue;
    }

    if (order.checkoutState === 'Aborting') {
      const reservations = await StockMovement.find({ orderId: _id, kind: 'Reserve', status: 'Applied' }).select('_id').lean();
      for (const reservation of reservations) {
        const index = Number(reservation._id.split(':').at(-1));
        const issue = await applyStockMovement(_id, index, 'Release', order.items[index]);
        if (issue) throw Conflict(`Stock recovery pending: ${issue}`, ERROR_CODES.CHECKOUT_IN_PROGRESS);
      }
      await Order.updateOne({ _id, checkoutState: 'Aborting' }, {
        $set: { checkoutState: 'Aborted', isActive: false, checkoutInProgress: false },
      });
      throw Conflict(order.checkoutFailure ?? 'Checkout could not reserve stock', ERROR_CODES.OUT_OF_STOCK);
    }

    await consumePurchasedCartItems(String(order.customerId), order.items);
    await Order.updateOne({ _id, checkoutState: 'Committed' }, {
      $set: { checkoutState: 'Completed', checkoutInProgress: false },
    });
    return Order.findById(_id).lean<OrderDoc>().orFail();
  }
}

import { Types } from 'mongoose';
import type { CustomerOrderSummary } from '../domain/adminCustomer.js';
import { Order, publishedOrders, type OrderDoc } from '../models/Order.model.js';
import { Product } from '../models/Product.model.js';
import { Appointment } from '../models/Appointment.model.js';
import { Customer, type CustomerDoc } from '../models/Customer.model.js';
import { NotFound, Conflict, BadRequest } from '../errors/httpErrors.js';
import { ERROR_CODES, type OrderStatus } from '../config/constants.js';
import { buildPageResult, type PageResult } from '../utils/pagination.js';
import * as shopNotifications from '../notifications/shopNotifications.js';
import { finishStockRestoration } from './orderStock.service.js';
import { notifyAfterCommit } from '../notifications/afterCommit.js';
import { canCustomerCancelOrder, canRejectOrderPayment, canVerifyOrderPayment, orderStatusActions } from '../domain/paymentWorkflow.js';

export { checkout, resumeCheckout } from './checkout.service.js';

export async function getCustomerOrderSummary(customerId: string): Promise<CustomerOrderSummary> {
  const [totals] = await Order.aggregate<CustomerOrderSummary>([
    { $match: { customerId: new Types.ObjectId(customerId), ...publishedOrders } },
    { $group: {
      _id: null,
      totalOrders: { $sum: 1 },
      pendingOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'Pending'] }, 1, 0] } },
      completedOrders: { $sum: { $cond: [{ $eq: ['$orderStatus', 'Delivered'] }, 1, 0] } },
      totalSpent: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'Verified'] }, { $ifNull: ['$paymentAmount', '$total'] }, 0] } },
    } },
  ]);
  return {
    totalOrders: totals?.totalOrders ?? 0, totalSpent: totals?.totalSpent ?? 0,
    pendingOrders: totals?.pendingOrders ?? 0, completedOrders: totals?.completedOrders ?? 0,
  };
}

export async function listOrdersForCustomer(
  customerId: string,
  query: { page: number; limit: number }
): Promise<PageResult<OrderDoc>> {
  const filter = { customerId, ...publishedOrders };
  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(query.limit).lean<OrderDoc[]>(),
    Order.countDocuments(filter),
  ]);
  return buildPageResult(data, total, query.page, query.limit);
}

export async function getOrderById(id: string, ownerCustomerId?: string): Promise<OrderDoc> {
  if (!/^[a-f\d]{24}$/i.test(id)) throw NotFound('Order not found');
  const filter: Record<string, unknown> = { _id: id, ...publishedOrders };
  if (ownerCustomerId) filter.customerId = ownerCustomerId;
  const order = await Order.findOne(filter).lean<OrderDoc>();
  if (!order) throw NotFound('Order not found');
  return order;
}

export async function getOrderForStaffReview(id: string) {
  const order = await getOrderById(id);
  if (order.paymentStatus !== 'Pending Verification') return order;
  const collation = { locale: 'en', strength: 2 as const };
  const [campaignClaim, verifiedOrder] = await Promise.all([
    Appointment.exists({ paymentReference: order.paymentReference, $or: [{ isActive: true }, { paymentStatus: 'Verified' }] }).collation(collation),
    Order.exists({ _id: { $ne: order._id }, paymentReference: order.paymentReference, paymentStatus: 'Verified' }).collation(collation),
  ]);
  return { ...order, paymentReferenceNeedsReview: !!(campaignClaim || verifiedOrder) };
}

async function updateOrderWorkflow(
  current: OrderDoc,
  nextStatus: OrderStatus,
  changedBy: string,
  changes: Record<string, unknown> = {},
  at = new Date(),
  ownerCustomerId?: string
): Promise<OrderDoc> {
  const updated = await Order.findOneAndUpdate(
    {
      _id: current._id,
      ...(ownerCustomerId ? { customerId: ownerCustomerId } : {}),
      orderStatus: current.orderStatus,
      paymentStatus: current.paymentStatus ?? { $exists: false },
      isActive: current.isActive ?? { $exists: false },
    },
    {
      $set: {
        ...changes,
        orderStatus: nextStatus,
        isActive: nextStatus !== 'Cancelled',
        ...(nextStatus === 'Cancelled' ? { stockRestorationStatus: 'Pending' } : {}),
      },
      ...(nextStatus !== current.orderStatus ? { $push: { statusHistory: { status: nextStatus, at, changedBy } } } : {}),
    },
    { new: true, runValidators: true }
  ).lean<OrderDoc>();
  if (!updated) throw Conflict('The order changed. Reload it before trying again.', ERROR_CODES.WORKFLOW_CONFLICT);
  return updated;
}

export async function updateOrderStatus(id: string, nextStatus: OrderStatus, changedBy: string): Promise<OrderDoc> {
  const current = await getOrderById(id);
  if (nextStatus === 'Cancelled' && current.orderStatus === 'Cancelled' && current.stockRestorationStatus === 'Pending') {
    return finishStockRestoration(current);
  }
  if (!orderStatusActions(current).includes(nextStatus)) {
    throw BadRequest(`Cannot move an order from ${current.orderStatus} to ${nextStatus} with its current payment status`);
  }

  const updated = await updateOrderWorkflow(current, nextStatus, changedBy);
  return nextStatus === 'Cancelled' ? finishStockRestoration(updated) : updated;
}

export async function cancelOrderByCustomer(customerId: string, orderId: string): Promise<OrderDoc> {
  const current = await getOrderById(orderId, customerId);
  const lastChange = current.statusHistory?.at(-1);
  if (current.orderStatus === 'Cancelled' && current.stockRestorationStatus === 'Pending' &&
      lastChange?.status === 'Cancelled' && lastChange.changedBy === 'customer') {
    return finishStockRestoration(current);
  }
  if (!canCustomerCancelOrder(current)) {
    throw Conflict('Only your pending order can be cancelled', ERROR_CODES.WORKFLOW_CONFLICT);
  }
  const updated = await updateOrderWorkflow(current, 'Cancelled', 'customer', {}, new Date(), customerId);
  return finishStockRestoration(updated);
}

function assertPendingVerification(order: OrderDoc): void {
  if (order.paymentStatus !== 'Pending Verification') {
    throw Conflict('Order payment is no longer awaiting verification', ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
  }
}

export async function verifyOrderPayment(orderId: string, adminId: string): Promise<OrderDoc> {
  const current = await getOrderById(orderId);
  assertPendingVerification(current);
  if (!canVerifyOrderPayment(current)) throw BadRequest('This order is no longer eligible for payment approval');
  const at = new Date();
  const updated = await updateOrderWorkflow(current, 'Approved', adminId, {
    paymentStatus: 'Verified', verifiedBy: adminId, verifiedAt: at,
  }, at);

  await notifyAfterCommit('order payment verified', orderId, async () => {
    const customer = await Customer.findById(updated.customerId).lean<CustomerDoc>();
    if (customer) await shopNotifications.sendOrderPaymentVerified(updated, customer);
  });
  return updated;
}

export async function rejectOrderPayment(orderId: string, adminId: string, reason?: string): Promise<OrderDoc> {
  const current = await getOrderById(orderId);
  if (current.orderStatus === 'Cancelled' && current.paymentStatus === 'Rejected' && current.stockRestorationStatus === 'Pending') {
    return finishStockRestoration(current);
  }
  assertPendingVerification(current);
  if (!canRejectOrderPayment(current)) throw BadRequest('This order is no longer eligible for payment rejection');
  const at = new Date();
  const updated = await updateOrderWorkflow(current, 'Cancelled', adminId, {
    paymentStatus: 'Rejected', paymentRejectionReason: reason ?? '', verifiedBy: adminId, verifiedAt: at,
  }, at);
  const restored = await finishStockRestoration(updated);

  await notifyAfterCommit('order payment rejected', orderId, async () => {
    const customer = await Customer.findById(updated.customerId).lean<CustomerDoc>();
    if (customer) await shopNotifications.sendOrderPaymentRejected(updated, customer, reason);
  });
  return restored;
}

// --- Admin listing/dashboard ---

export async function listOrdersAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  orderStatus?: OrderStatus;
  paymentStatus?: string;
  inventory?: 'Checkout recovery' | 'Restoration pending' | 'Restoration unresolved' | 'Restoration completed';
}): Promise<PageResult<OrderDoc>> {
  const filter: Record<string, unknown> = query.inventory === 'Checkout recovery' ? { checkoutInProgress: true } : { ...publishedOrders };
  if (query.inventory === 'Restoration pending' || query.inventory === 'Restoration unresolved') filter.stockRestorationStatus = 'Pending';
  if (query.inventory === 'Restoration unresolved') filter.stockRestorationIssue = { $exists: true };
  if (query.inventory === 'Restoration completed') filter.stockRestorationStatus = 'Completed';
  if (query.orderStatus) filter.orderStatus = query.orderStatus;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { orderNumber: { $regex: escaped, $options: 'i' } },
      { shippingName: { $regex: escaped, $options: 'i' } },
      { shippingPhone: { $regex: escaped, $options: 'i' } },
      { paymentReference: { $regex: escaped, $options: 'i' } },
    ];
  }

  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean<OrderDoc[]>(),
    Order.countDocuments(filter),
  ]);
  return buildPageResult(data, total, query.page, query.limit);
}

export async function getShopDashboardStats() {
  const [totalProducts, totalOrders, statusCounts, paymentStatusCounts, revenueAgg, lowStockProducts, newCustomers] =
    await Promise.all([
      Product.countDocuments({ archivedAt: { $exists: false } }),
      Order.countDocuments(publishedOrders),
      Order.aggregate([{ $match: publishedOrders }, { $group: { _id: '$orderStatus', count: { $sum: 1 } } }]),
      Order.aggregate([{ $match: publishedOrders }, { $group: { _id: '$paymentStatus', count: { $sum: 1 } } }]),
      Order.aggregate([
        { $match: { ...publishedOrders, paymentStatus: 'Verified' } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$paymentAmount', '$total'] } } } },
      ]),
      Product.countDocuments({
        isEnabled: true,
        $or: [
          { hasVariants: false, stock: { $lte: 5 } },
          { hasVariants: true, variants: { $elemMatch: { stock: { $lte: 5 }, isEnabled: { $ne: false }, isRetired: { $ne: true } } } },
        ],
      }),
      Customer.countDocuments({
        createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      }),
    ]);

  const byOrderStatus: Record<string, number> = {
    Pending: 0,
    Approved: 0,
    Processing: 0,
    Shipped: 0,
    Delivered: 0,
    Cancelled: 0,
  };
  for (const row of statusCounts as { _id: string; count: number }[]) byOrderStatus[row._id] = row.count;

  const byPaymentStatus: Record<string, number> = { 'Pending Verification': 0, Verified: 0, Rejected: 0 };
  for (const row of paymentStatusCounts as { _id: string; count: number }[]) byPaymentStatus[row._id] = row.count;

  return {
    totalProducts,
    totalOrders,
    byOrderStatus,
    byPaymentStatus,
    revenue: (revenueAgg[0] as { total: number } | undefined)?.total ?? 0,
    lowStockProducts,
    newCustomers,
  };
}

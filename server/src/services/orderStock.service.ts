import { Order, type OrderDoc } from '../models/Order.model.js';
import { applyStockMovement } from './stockMovement.service.js';
import { logger } from '../utils/logger.js';

export async function finishStockRestoration(order: OrderDoc): Promise<OrderDoc> {
  let issue: string | undefined;
  try {
    for (const [index, item] of order.items.entries()) {
      const unresolved = await applyStockMovement(order._id, index, 'Restore', item);
      if (unresolved) issue ??= `Line ${index + 1}: ${unresolved}`;
    }
  } catch (error) {
    issue = 'Stock write interrupted. Retry restoration.';
    logger.error('Order stock restoration awaits retry', { orderId: String(order._id), error: String(error) });
  }
  try {
    const result = await Order.findOneAndUpdate(
      { _id: order._id, orderStatus: 'Cancelled', stockRestorationStatus: 'Pending' },
      issue ? { $set: { stockRestorationIssue: issue } }
        : { $set: { stockRestorationStatus: 'Completed' }, $unset: { stockRestorationIssue: '' } },
      { new: true },
    ).lean<OrderDoc>();
    return result ?? await Order.findById(order._id).lean<OrderDoc>() ?? order;
  } catch (error) {
    logger.error('Stock restoration status update awaits retry', { orderId: String(order._id), error: String(error) });
    return order;
  }
}

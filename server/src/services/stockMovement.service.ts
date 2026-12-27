import { Types } from 'mongoose';
import { Product, type ProductDoc } from '../models/Product.model.js';
import { StockMovement } from '../models/StockMovement.model.js';
import { Conflict } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';

type StockTarget = {
  productId: Types.ObjectId;
  variantId?: Types.ObjectId | null;
  variantLabel: string | null;
  quantity: number;
  unitPriceRegular: number;
  unitPriceDiscounted: number;
};

export const stockRevisionFilter = (revision: number) => revision === 0 ? { $in: [0, null] } : revision;

function targetFor(product: ProductDoc, item: StockTarget, reserving: boolean) {
  if (reserving && (!product.isEnabled || product.archivedAt)) return { issue: 'Product unavailable' };
  if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) return { issue: 'Invalid stock quantity' };

  const variants = item.variantId
    ? product.variants.filter(variant => variant._id.equals(item.variantId!))
    : item.variantId === undefined && item.variantLabel
      ? product.variants.filter(variant => variant.label === item.variantLabel || variant.previousLabels?.includes(item.variantLabel!))
      : [];
  const needsVariant = !!item.variantId || (item.variantId === undefined && !!item.variantLabel);
  if (needsVariant && variants.length !== 1) {
    return { issue: variants.length ? 'Ambiguous historical variant' : 'Original variant is missing' };
  }
  const variant = variants[0];
  if (reserving && (Boolean(product.hasVariants) !== !!variant || variant?.isRetired || variant?.isEnabled === false)) {
    return { issue: 'Selected variant unavailable' };
  }
  if (!variant && item.variantId === undefined && product.hasVariants) {
    return { issue: 'Historical base stock target is ambiguous' };
  }
  const target = variant ?? product;
  if (!Number.isSafeInteger(target.stock) || (target.stock ?? 0) < 0) return { issue: 'Invalid current stock' };
  if (reserving && (target.priceRegular !== item.unitPriceRegular || target.priceDiscounted !== item.unitPriceDiscounted)) {
    return { issue: 'Price changed' };
  }
  if (reserving && (target.stock ?? 0) < item.quantity) return { issue: 'Insufficient stock' };
  if (!reserving && !Number.isSafeInteger((target.stock ?? 0) + item.quantity)) return { issue: 'Stock adjustment exceeds supported quantity' };
  return { variantId: variant?._id };
}

/** Acknowledge the durable product receipt before freeing the product's only receipt slot. */
async function acknowledge(productId: Types.ObjectId, movementId: string) {
  const movement = await StockMovement.findOneAndUpdate(
    { _id: movementId, productId, status: { $in: ['Pending', 'Applied'] } },
    { $set: { status: 'Applied' }, $unset: { issue: '' } },
    { new: true },
  ).lean();
  if (!movement) throw new Error('Inventory movement receipt needs reconciliation');
  await Product.updateOne({ _id: productId, inventoryOperation: movementId }, { $unset: { inventoryOperation: '' } });
}

/** Returns a business reason for a declined reservation or unresolved credit. A database
 * failure propagates and leaves the journal and product safely retryable. */
export async function applyStockMovement(
  orderId: Types.ObjectId,
  line: number,
  kind: 'Reserve' | 'Release' | 'Restore',
  item: StockTarget,
): Promise<string | undefined> {
  const id = `${orderId}:${kind}:${line}`;
  const reserving = kind === 'Reserve';
  try {
    await StockMovement.updateOne({ _id: id }, {
      $setOnInsert: { productId: item.productId, orderId, kind, status: 'Pending' },
    }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  for (let attempt = 0; attempt < 40; attempt++) {
    const movement = await StockMovement.findById(id).lean();
    if (movement?.status === 'Applied') return;
    if (movement?.status === 'Declined') return movement.issue ?? 'Stock reservation declined';

    const product = await Product.findById(item.productId)
      .select('+inventoryOperation +stockRestorationReceipts +variants.previousLabels').lean<ProductDoc>();
    if (product?.inventoryOperation) {
      await acknowledge(item.productId, product.inventoryOperation);
      continue;
    }

    if (kind === 'Restore' && product?.stockRestorationReceipts?.includes(`${orderId}:${line}`)) {
      await StockMovement.updateOne({ _id: id, status: 'Pending' }, { $set: { status: 'Applied' }, $unset: { issue: '' } });
      return;
    }

    const revision = product?.inventoryRevision ?? 0;
    const planned = movement?.plannedRevision ?? undefined;
    if (planned !== undefined && planned > revision && product) continue;
    const target = product ? targetFor(product, item, reserving) : { issue: 'Original product is missing' };
    if (target.issue) {
      const result = await StockMovement.updateOne(
        { _id: id, status: 'Pending', plannedRevision: planned ?? { $exists: false } },
        { $set: { issue: target.issue, ...(reserving ? { status: 'Declined' } : {}) } },
      );
      if (result.matchedCount) return target.issue;
      continue;
    }

    if (planned !== revision) {
      const result = await StockMovement.updateOne(
        { _id: id, status: 'Pending', plannedRevision: planned ?? { $exists: false } },
        { $set: { plannedRevision: revision } },
      );
      if (!result.matchedCount) continue;
      // Read the plan and product again. A stale snapshot cannot abandon a newer plan.
      continue;
    }

    const variantId = target.variantId;
    const availability = reserving ? { stock: { $gte: item.quantity }, priceRegular: item.unitPriceRegular, priceDiscounted: item.unitPriceDiscounted } : {};
    const sku = variantId ? {
      variants: { $elemMatch: { _id: variantId, ...availability, ...(reserving ? { isEnabled: { $ne: false }, isRetired: { $ne: true } } : {}) } },
    } : availability;
    const result = await Product.updateOne(
      {
        _id: item.productId, inventoryRevision: stockRevisionFilter(revision), inventoryOperation: { $exists: false },
        ...sku,
        ...(reserving ? { isEnabled: true, archivedAt: { $exists: false }, hasVariants: variantId ? true : { $ne: true } } : {}),
      },
      {
        $inc: { [variantId ? 'variants.$.stock' : 'stock']: reserving ? -item.quantity : item.quantity, inventoryRevision: 1 },
        $set: { inventoryOperation: id },
      },
    );
    if (result.modifiedCount) {
      await acknowledge(item.productId, id);
      return;
    }
  }
  throw Conflict('Inventory is changing. Retry this operation.', ERROR_CODES.WORKFLOW_CONFLICT);
}

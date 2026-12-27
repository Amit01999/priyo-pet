import { Types } from 'mongoose';
import { createHash } from 'node:crypto';
import { Cart, type CartDoc, type CartItem } from '../models/Cart.model.js';
import { Product, type ProductDoc } from '../models/Product.model.js';
import { NotFound, BadRequest, Conflict } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { resolvePricing } from './product.service.js';
import { getShopSettings } from './shopSettings.service.js';

export interface CartLineView {
  productId: string;
  productSlug: string;
  name: string;
  image: string;
  variantId: string | null;
  variantLabel: string | null;
  priceRegular: number;
  priceDiscounted: number;
  quantity: number;
  lineTotal: number;
  availableStock: number;
  isAvailable: boolean;
  unavailableReason?: string;
  lineId: string;
}

export interface CartView {
  items: CartLineView[];
  subtotal: number;
  deliveryCharge: number;
  total: number;
  quote: string;
}

async function getOrCreateCart(customerId: string): Promise<CartDoc> {
  const existing = await Cart.findOne({ customerId }).lean<CartDoc>();
  if (existing) return existing;
  try {
    return await Cart.findOneAndUpdate({ customerId }, { $setOnInsert: { items: [] } },
      { upsert: true, new: true }).lean<CartDoc>().orFail();
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    return Cart.findOne({ customerId }).lean<CartDoc>().orFail();
  }
}

const newLineId = () => new Types.ObjectId().toString();

async function changeCart(customerId: string, change: (items: CartItem[]) => CartItem[] | undefined): Promise<CartDoc> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const cart = await getOrCreateCart(customerId);
    const items = change(cart.items);
    if (!items) return cart;
    const updated = await Cart.findOneAndUpdate(
      { _id: cart._id, revision: cart.revision ?? { $exists: false } },
      { $set: { items }, $inc: { revision: 1 } },
      { new: true },
    ).lean<CartDoc>();
    if (updated) return updated;
  }
  throw Conflict('Your cart is changing. Please retry.', ERROR_CODES.WORKFLOW_CONFLICT);
}

function sameItem(a: { productId: Types.ObjectId | string; variantId: Types.ObjectId | string | null }, productId: string, variantId: string | null) {
  return String(a.productId) === String(productId) && String(a.variantId ?? '') === String(variantId ?? '');
}

export async function addItemToCart(
  customerId: string,
  productId: string,
  variantId: string | null,
  quantity: number
): Promise<CartView> {
  const product = await Product.findOne({ _id: productId, isEnabled: true }).lean<ProductDoc>();
  if (!product) throw NotFound('Product not found');
  const pricing = resolvePricing(product, variantId);
  await changeCart(customerId, items => {
    const existing = items.find(item => sameItem(item, productId, variantId));
    if ((existing?.quantity ?? 0) + quantity > pricing.stock) throw Conflict('Insufficient stock for this selection', ERROR_CODES.OUT_OF_STOCK);
    if (existing) existing.quantity += quantity;
    else items.push({ productId: product._id, variantId: pricing.variantId, quantity, lineId: newLineId() });
    return items;
  });
  return getCartView(customerId);
}

export async function updateCartItemQuantity(
  customerId: string,
  productId: string,
  variantId: string | null,
  quantity: number
): Promise<CartView> {
  if (quantity < 1) throw BadRequest('Quantity must be at least 1');
  await changeCart(customerId, items => {
    const item = items.find(i => sameItem(i, productId, variantId));
    if (!item) throw NotFound('Item not found in cart');
    if (item.quantity === quantity) return;
    item.quantity = quantity;
    item.lineId = newLineId();
    return items;
  });
  return getCartView(customerId);
}

export async function removeCartItem(customerId: string, productId: string, variantId: string | null): Promise<CartView> {
  await changeCart(customerId, items => items.filter(i => !sameItem(i, productId, variantId)));
  return getCartView(customerId);
}

export async function consumePurchasedCartItems(customerId: string, purchased: { cartLineId?: string; quantity: number }[]) {
  const quantities = new Map(purchased.map(item => [item.cartLineId, item.quantity]));
  await changeCart(customerId, items => {
    if (!items.some(item => item.lineId && quantities.has(item.lineId))) return;
    return items.flatMap(item => {
      const quantity = item.lineId ? quantities.get(item.lineId) : undefined;
      if (quantity === undefined) return [item];
      return item.quantity > quantity ? [{ ...item, quantity: item.quantity - quantity, lineId: newLineId() }] : [];
    });
  });
}

export async function getCartView(customerId: string): Promise<CartView> {
  const cart = await changeCart(customerId, items => items.some(item => !item.lineId)
    ? items.map(item => item.lineId ? item : { ...item, lineId: newLineId() }) : undefined);
  const settings = await getShopSettings();

  const productIds = cart.items.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: productIds } }).lean<ProductDoc[]>();
  const productMap = new Map(products.map((p) => [String(p._id), p]));

  const items: CartLineView[] = [];
  for (const cartItem of cart.items) {
    const product = productMap.get(String(cartItem.productId));
    let pricing;
    let unavailableReason: string | undefined;
    if (!product?.isEnabled || product.archivedAt) unavailableReason = 'পণ্যটি আর কেনা যাচ্ছে না';
    else {
      try {
        pricing = resolvePricing(product, cartItem.variantId ? String(cartItem.variantId) : null);
        if (pricing.stock < cartItem.quantity) unavailableReason = 'চাওয়া পরিমাণ স্টকে নেই';
      } catch {
        unavailableReason = 'নির্বাচিত ধরনটি আর কেনা যাচ্ছে না';
      }
    }

    items.push({
      lineId: cartItem.lineId!,
      productId: String(cartItem.productId),
      productSlug: product?.isEnabled && !product.archivedAt ? product.slug : '',
      name: (product?.name ?? 'অনুপলব্ধ পণ্য') + (pricing?.label ? ` (${pricing.label})` : ''),
      image: product?.images[0] ?? '',
      variantId: cartItem.variantId ? String(cartItem.variantId) : null,
      variantLabel: pricing?.label ?? null,
      priceRegular: pricing?.priceRegular ?? 0,
      priceDiscounted: pricing?.priceDiscounted ?? 0,
      quantity: cartItem.quantity,
      lineTotal: (pricing?.priceDiscounted ?? 0) * cartItem.quantity,
      availableStock: pricing?.stock ?? 0,
      isAvailable: !unavailableReason,
      unavailableReason,
    });
  }

  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const deliveryCharge = items.length > 0 ? settings.deliveryChargeBdt : 0;
  const quote = createHash('sha256').update(JSON.stringify([
    String(cart.customerId), cart.revision ?? 0, deliveryCharge,
    items.map(item => [item.lineId, item.priceRegular, item.priceDiscounted, item.isAvailable]),
  ])).digest('hex');
  return { items, subtotal, deliveryCharge, total: subtotal + deliveryCharge, quote };
}

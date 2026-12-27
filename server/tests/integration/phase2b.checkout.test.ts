import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { Appointment, Cart, Customer, Order, Product } from '../../src/models/index.js';
import { StockMovement } from '../../src/models/StockMovement.model.js';
import { addItemToCart, getCartView, updateCartItemQuantity } from '../../src/services/cart.service.js';
import { checkout, resumeCheckout } from '../../src/services/checkout.service.js';
import { cancelOrderByCustomer, getOrderForStaffReview, listOrdersAdmin, listOrdersForCustomer, rejectOrderPayment, updateOrderStatus } from '../../src/services/order.service.js';
import { deleteProduct, getProductByIdAdmin, getProductBySlug, updateProduct } from '../../src/services/product.service.js';
import { updateShopSettings } from '../../src/services/shopSettings.service.js';
import * as notifications from '../../src/notifications/shopNotifications.js';

const customerId = () => new Types.ObjectId().toString();
const payload = (paymentReference = `TEST-${randomUUID().slice(0, 12)}`) => ({
  shippingName: 'Checkout Fixture', shippingPhone: '01700000000', shippingAddress: 'Fixture street',
  shippingDistrict: 'Fixture district', paymentConfirmedByUser: true as const,
  paymentReference, checkoutKey: randomUUID(),
});
const product = (stock = 5) => Product.create({
  name: 'Checkout product', slug: `fixture-${randomUUID()}`, priceRegular: 100, priceDiscounted: 90, stock,
});
const variants = () => Product.create({
  name: 'Variant product', slug: `fixture-${randomUUID()}`, hasVariants: true,
  variants: [
    { label: 'Small', stock: 1, priceRegular: 100, priceDiscounted: 80 },
    { label: 'Large', stock: 8, priceRegular: 150, priceDiscounted: 120 },
  ],
});
const stock = async (id: Types.ObjectId) => (await Product.findById(id).lean())?.stock;
const cart = (owner: string, items: { productId: Types.ObjectId; variantId?: Types.ObjectId; quantity: number }[]) => Cart.create({ customerId: owner, items });

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

afterEach(() => vi.restoreAllMocks());

describe('Phase 2B checkout consistency on standalone MongoDB', () => {
  it('snapshots authoritative single-product discount and delivery and clears only the purchased line', async () => {
    const owner = customerId();
    const p = await product();
    await updateShopSettings({ deliveryChargeBdt: 75 });
    await addItemToCart(owner, p.id, null, 2);
    const quote = (await getCartView(owner)).quote;
    const result = await checkout(owner, { ...payload(), quote });
    expect(result).toMatchObject({ paymentStatus: 'Pending Verification', orderStatus: 'Pending', subtotal: 180, deliveryCharge: 75, paymentAmount: 255, checkoutState: 'Completed' });
    expect(result.items[0]).toMatchObject({ variantId: null, unitPriceRegular: 100, unitPriceDiscounted: 90, quantity: 2 });
    expect(result.items[0].cartLineId).toBeUndefined();
    expect(await stock(p._id)).toBe(3);
    expect((await getCartView(owner)).items).toEqual([]);
    expect((await listOrdersForCustomer(owner, { page: 1, limit: 10 })).total).toBe(1);
  });

  it('deducts the exact variants and base product in a multi-line order', async () => {
    const owner = customerId();
    const p = await product();
    const v = await variants();
    await cart(owner, [{ productId: p._id, quantity: 2 },
      { productId: v._id, variantId: v.variants[0]._id, quantity: 1 },
      { productId: v._id, variantId: v.variants[1]._id, quantity: 3 }]);
    const order = await checkout(owner, payload());
    expect(order.subtotal).toBe(620);
    expect(String(order.items[1].variantId)).toBe(String(v.variants[0]._id));
    expect(String(order.items[2].variantId)).toBe(String(v.variants[1]._id));
    expect(await stock(p._id)).toBe(3);
    expect((await Product.findById(v._id))!.variants.map(entry => entry.stock)).toEqual([0, 5]);
  });

  it('cannot satisfy one variant’s request with a different variant’s stock', async () => {
    const owner = customerId();
    const v = await variants();
    await cart(owner, [{ productId: v._id, variantId: v.variants[0]._id, quantity: 2 }]);
    await expect(checkout(owner, payload())).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
    expect((await Product.findById(v._id))!.variants.map(entry => entry.stock)).toEqual([1, 8]);
    expect((await getCartView(owner)).items[0]).toMatchObject({ isAvailable: false, quantity: 2, availableStock: 1 });
    expect(await Order.countDocuments()).toBe(0);
  });

  it('gives two simultaneous buyers competing for the last unit only one published order', async () => {
    const p = await product(1);
    const buyers = [customerId(), customerId()];
    await Promise.all(buyers.map(owner => cart(owner, [{ productId: p._id, quantity: 1 }])));
    const beforeBothWrites = gate();
    const native = Product.collection.updateOne.bind(Product.collection);
    let arrivals = 0;
    vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
      if (args[1].$inc?.stock === -1 && ++arrivals <= 2) {
        if (arrivals === 2) beforeBothWrites.release();
        await beforeBothWrites.promise;
      }
      return native(...args);
    });
    const results = await Promise.allSettled(buyers.map(owner => checkout(owner, payload())));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await stock(p._id)).toBe(0);
    expect(await Order.countDocuments({ checkoutState: 'Completed' })).toBe(1);
    expect(await Order.countDocuments({ checkoutState: 'Aborted' })).toBe(1);
    expect(await Cart.countDocuments({ 'items.0': { $exists: true } })).toBe(1);
  });

  it('replays simultaneous retries and a later timeout retry once, rejects a changed fingerprint and allows a new purchase', async () => {
    const customer = await Customer.create({ name: 'Replay Fixture', email: 'replay@example.test', passwordHash: 'unused' });
    const owner = customer.id;
    const p = await product();
    await cart(owner, [{ productId: p._id, quantity: 1 }]);
    const input = { ...payload(), quote: (await getCartView(owner)).quote };
    const send = vi.spyOn(notifications, 'sendOrderReceived').mockResolvedValue(undefined);
    const results = await Promise.all([checkout(owner, input), checkout(owner, input), checkout(owner, input)]);
    expect(new Set(results.map(result => String(result._id))).size).toBe(1);
    expect((await checkout(owner, input))._id).toEqual(results[0]._id);
    await expect(checkout(owner, { ...input, notes: 'different' })).rejects.toMatchObject({ errorCode: 'CHECKOUT_CONFLICT' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await stock(p._id)).toBe(4);
    await addItemToCart(owner, p.id, null, 1);
    await expect(checkout(owner, payload(input.paymentReference.toLowerCase()))).rejects.toMatchObject({ errorCode: 'DUPLICATE_PAYMENT_REFERENCE' });
    expect(await stock(p._id)).toBe(4);
    const next = await checkout(owner, payload());
    expect(next._id).not.toEqual(results[0]._id);
    expect(await stock(p._id)).toBe(3);
  });

  it('prevents double orders when distinct keys hold the same earlier cart snapshot', async () => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 1 }]);
    await getCartView(owner);
    const reached = gate();
    const release = gate();
    const native = Order.collection.insertOne.bind(Order.collection);
    vi.spyOn(Order.collection, 'insertOne').mockImplementationOnce(async (...args) => {
      reached.release();
      await release.promise;
      return native(...args);
    });
    const delayed = checkout(owner, payload()).catch(error => error);
    await reached.promise;
    try {
      await checkout(owner, payload());
    } finally { release.release(); }
    expect(await delayed).toMatchObject({ errorCode: 'OUT_OF_STOCK' });
    expect(await stock(p._id)).toBe(4);
    expect((await listOrdersForCustomer(owner, { page: 1, limit: 10 })).total).toBe(1);
  });

  it('compensates earlier lines if the selected variant runs short during a later stock write', async () => {
    const first = await product();
    const second = await variants();
    const smallId = second.variants[0]._id;
    const owner = customerId();
    await cart(owner, [{ productId: first._id, quantity: 2 }, { productId: second._id, variantId: smallId, quantity: 1 }]);
    const native = Product.collection.updateOne.bind(Product.collection);
    let depleted = false;
    vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
      if (String(args[0]._id) === second.id && args[1].$inc?.['variants.$.stock'] === -1 && !depleted) {
        depleted = true;
        await native({ _id: second._id, 'variants._id': smallId }, { $set: { 'variants.$.stock': 0 }, $inc: { inventoryRevision: 1 } });
      }
      return native(...args);
    });
    const input = payload();
    await expect(checkout(owner, input)).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
    await expect(checkout(owner, input)).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
    expect(await stock(first._id)).toBe(5);
    expect((await Product.findById(second._id))!.variants.map(entry => entry.stock)).toEqual([0, 8]);
    expect((await getCartView(owner)).items.map(item => item.quantity)).toEqual([2, 1]);
    expect(await StockMovement.countDocuments({ kind: 'Release', status: 'Applied' })).toBe(1);
  });

  it('leaves all stock intact if creating the durable order intent fails', async () => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 2 }]);
    const insert = vi.spyOn(Order.collection, 'insertOne').mockRejectedValueOnce(new Error('Test insert unavailable'));
    const input = payload();
    await expect(checkout(owner, input)).rejects.toThrow('Test insert unavailable');
    expect(await stock(p._id)).toBe(5);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect((await getCartView(owner)).items[0].quantity).toBe(2);
    insert.mockRestore();
    await expect(checkout(owner, input)).resolves.toMatchObject({ checkoutState: 'Completed' });
    expect(await stock(p._id)).toBe(3);
  });

  it.each(['before', 'after'] as const)('recovers a publication write failure %s the order became visible', async when => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 2 }]);
    const native = Order.collection.findOneAndUpdate.bind(Order.collection);
    const mocked = vi.spyOn(Order.collection, 'findOneAndUpdate').mockImplementationOnce(async (...args) => {
      if (when === 'after') await native(...args);
      throw new Error('Test order publication interruption');
    });
    const input = payload();
    await expect(checkout(owner, input)).rejects.toThrow('Test order publication interruption');
    expect(await stock(p._id)).toBe(3);
    expect((await getCartView(owner)).items[0].quantity).toBe(2);
    expect((await listOrdersForCustomer(owner, { page: 1, limit: 10 })).total).toBe(when === 'after' ? 1 : 0);
    mocked.mockRestore();
    const recovered = await resumeCheckout({ customerId: owner, checkoutKey: input.checkoutKey });
    expect(recovered.checkoutState).toBe('Completed');
    expect(recovered.statusHistory).toHaveLength(1);
    expect(await stock(p._id)).toBe(3);
    expect((await getCartView(owner)).items).toEqual([]);
  });

  it('recovers an ambiguous inventory write and keeps a late worker from writing the same movement again', async () => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 2 }]);
    const native = Product.collection.updateOne.bind(Product.collection);
    const reached = gate();
    const release = gate();
    let seen = 0;
    const mocked = vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
      if (args[1].$inc?.stock === -2) {
        if (++seen === 1) { reached.release(); await release.promise; }
        else if (seen === 2) { await native(...args); throw new Error('Test stock response lost'); }
      }
      return native(...args);
    });
    const input = payload();
    const delayed = checkout(owner, input);
    await reached.promise;
    try {
      await expect(checkout(owner, input)).rejects.toThrow('Test stock response lost');
      expect(await stock(p._id)).toBe(3);
      await expect(resumeCheckout({ customerId: owner, checkoutKey: input.checkoutKey })).resolves.toMatchObject({ checkoutState: 'Completed' });
    } finally { release.release(); }
    await delayed;
    mocked.mockRestore();
    expect(await stock(p._id)).toBe(3);
    expect(await StockMovement.countDocuments({ status: 'Applied' })).toBe(1);
    expect((await Product.findById(p._id).select('+inventoryOperation'))!.inventoryOperation).toBeUndefined();
  });

  it('preserves additions, replacements and unrelated items during checkout and retry', async () => {
    const [first, second, third] = await Promise.all([product(), product(), product()]);
    const owner = customerId();
    await cart(owner, [{ productId: first._id, quantity: 1 }, { productId: second._id, quantity: 1 }]);
    await getCartView(owner);
    const reached = gate();
    const release = gate();
    const native = Product.collection.updateOne.bind(Product.collection);
    vi.spyOn(Product.collection, 'updateOne').mockImplementationOnce(async (...args) => {
      reached.release(); await release.promise;
      return native(...args);
    });
    const input = payload();
    const running = checkout(owner, input);
    await reached.promise;
    try {
      await Promise.all([
        addItemToCart(owner, first.id, null, 1), updateCartItemQuantity(owner, second.id, null, 3), addItemToCart(owner, third.id, null, 2),
      ]);
    } finally { release.release(); }
    const saved = await running;
    expect((await checkout(owner, input))._id).toEqual(saved._id);
    expect((await getCartView(owner)).items.map(item => [item.productId, item.quantity])).toEqual([[first.id, 1], [second.id, 3], [third.id, 2]]);
    expect(await stock(first._id)).toBe(4);
    expect(await stock(second._id)).toBe(4);
    expect(await stock(third._id)).toBe(5);
  });

  it('detects a changed quote before deducting stock or accepting a payment claim', async () => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 1 }]);
    const quote = (await getCartView(owner)).quote;
    await updateProduct(p.id, { priceDiscounted: 95 });
    await expect(checkout(owner, { ...payload(), quote })).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
    expect(await Order.countDocuments()).toBe(0);
    expect(await stock(p._id)).toBe(5);
    expect(await getCartView(owner)).toMatchObject({ subtotal: 95, deliveryCharge: 60, total: 155 });
  });

  it('keeps a previous price/label snapshot, preserves IDs on rename, and credits archived stock once', async () => {
    const p = await variants();
    const small = p.variants[0];
    const owner = customerId();
    await cart(owner, [{ productId: p._id, variantId: small._id, quantity: 1 }]);
    const order = await checkout(owner, payload());
    const edited = await updateProduct(p.id, {
      inventoryRevision: 0, variants: p.variants.map(variant => ({
        _id: String(variant._id), label: `New ${variant.label}`, priceRegular: 200, priceDiscounted: 160,
      })),
    });
    expect(edited.variants.map(variant => String(variant._id))).toEqual(p.variants.map(variant => String(variant._id)));
    expect(edited.variants[0].stock).toBe(0);
    await deleteProduct(p.id);
    await expect(getProductBySlug(p.slug)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getProductByIdAdmin(p.id)).rejects.toMatchObject({ statusCode: 404 });
    const results = await Promise.allSettled([cancelOrderByCustomer(owner, String(order._id)), cancelOrderByCustomer(owner, String(order._id))]);
    expect(results.some(result => result.status === 'fulfilled')).toBe(true);
    const cancelled = await Order.findById(order._id).lean();
    expect(cancelled).toMatchObject({ orderStatus: 'Cancelled', paymentStatus: 'Pending Verification', stockRestorationStatus: 'Completed' });
    expect(cancelled?.statusHistory).toHaveLength(2);
    expect(cancelled?.items[0]).toMatchObject({ variantLabel: 'Small', unitPriceDiscounted: 80 });
    expect((await Product.findById(p._id))!.variants.map(variant => variant.stock)).toEqual([1, 8]);
  });

  it('rejects purchases of disabled or retired variants and shows both unavailable cart lines', async () => {
    const p = await variants();
    const owner = customerId();
    await cart(owner, p.variants.map(variant => ({ productId: p._id, variantId: variant._id, quantity: 1 })));
    const first = p.variants[0];
    await updateProduct(p.id, { inventoryRevision: 0, variants: [{ _id: String(first._id), label: first.label,
      priceRegular: first.priceRegular, priceDiscounted: first.priceDiscounted, isEnabled: false }] });
    expect((await getProductBySlug(p.slug)).variants).toEqual([]);
    expect((await getCartView(owner)).items.map(item => item.isAvailable)).toEqual([false, false]);
    await expect(checkout(owner, payload())).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
  });

  it('does not restore stale editor quantities over purchases or permit a stale explicit override', async () => {
    const p = await product(100);
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 5 }]);
    const native = Product.collection.updateOne.bind(Product.collection);
    const reached = gate();
    const resume = gate();
    vi.spyOn(Product.collection, 'updateOne').mockImplementationOnce(async (...args) => {
      const result = await native(...args);
      reached.release();
      await resume.promise;
      return result;
    });
    const buying = checkout(owner, payload());
    await reached.promise;
    try {
      await expect(updateProduct(p.id, { description: 'New description', catalogRevision: 0, inventoryRevision: 0 })).resolves.toMatchObject({ stock: 95 });
      await expect(updateProduct(p.id, { stock: 100, inventoryRevision: 0 })).rejects.toMatchObject({ statusCode: 409 });
    } finally { resume.release(); }
    await buying;
    const current = await getProductByIdAdmin(p.id);
    await updateProduct(p.id, { stock: 96, inventoryRevision: current.inventoryRevision });
    expect(await stock(p._id)).toBe(96);
  });

  it('recovers after a lost cart-write response without consuming the remaining quantity twice', async () => {
    const p = await product();
    const owner = customerId();
    await addItemToCart(owner, p.id, null, 1);
    const input = payload();
    const native = Cart.collection.findOneAndUpdate.bind(Cart.collection);
    const mocked = vi.spyOn(Cart.collection, 'findOneAndUpdate').mockImplementationOnce(async (...args) => {
      await native(...args);
      throw new Error('Test cart response lost');
    });
    await expect(checkout(owner, input)).rejects.toThrow('Test cart response lost');
    mocked.mockRestore();
    await addItemToCart(owner, p.id, null, 1);
    await checkout(owner, input);
    expect((await getCartView(owner)).items[0].quantity).toBe(1);
    expect(await stock(p._id)).toBe(4);
  });

  it('protects checkout recovery by customer identity and returns the same HTTP order on retry', async () => {
    const app = createApp();
    async function register(email: string) {
      const result = await request(app).post('/api/customer/auth/register').send({ email, name: 'Checkout fixture', password: 'FixturePassword123!' }).expect(201);
      return { owner: result.body.data.customer.id as string, auth: `Bearer ${result.body.data.accessToken}` };
    }
    const first = await register('shop-first@example.test');
    const second = await register('shop-second@example.test');
    const p = await product();
    await cart(first.owner, [{ productId: p._id, quantity: 1 }]);
    const input = { ...payload(), quote: (await getCartView(first.owner)).quote };
    const created = await request(app).post('/api/customer/orders').set('Authorization', first.auth).send(input).expect(201);
    await request(app).post('/api/customer/orders/checkout/recover').set('Authorization', second.auth).send({ checkoutKey: input.checkoutKey }).expect(404);
    const replay = await request(app).post('/api/customer/orders/checkout/recover').set('Authorization', first.auth).send({ checkoutKey: input.checkoutKey }).expect(200);
    expect(replay.body.data._id).toBe(created.body.data._id);
    expect(replay.body.data.checkoutKey).toBeUndefined();
    expect(await stock(p._id)).toBe(4);
  });

  it('resumes an interrupted compensation without adding units a second time', async () => {
    const [first, second] = await Promise.all([product(), product()]);
    const owner = customerId();
    await cart(owner, [{ productId: first._id, quantity: 2 }, { productId: second._id, quantity: 2 }]);
    const native = Product.collection.updateOne.bind(Product.collection);
    let depleted = false;
    const spy = vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
      if (String(args[0]._id) === second.id && args[1].$inc?.stock === -2 && !depleted) {
        depleted = true;
        await native({ _id: second._id }, { $set: { stock: 0 }, $inc: { inventoryRevision: 1 } });
      }
      if (String(args[0]._id) === first.id && args[1].$inc?.stock === 2) {
        await native(...args);
        throw new Error('Test compensation response lost');
      }
      return native(...args);
    });
    const input = payload();
    await expect(checkout(owner, input)).rejects.toThrow('Test compensation response lost');
    expect(await stock(first._id)).toBe(5);
    const recovery = await listOrdersAdmin({ page: 1, limit: 10, inventory: 'Checkout recovery' });
    expect(recovery.data[0]).toMatchObject({ checkoutState: 'Aborting' });
    expect((await listOrdersForCustomer(owner, { page: 1, limit: 10 })).total).toBe(0);
    spy.mockRestore();
    await expect(resumeCheckout({ _id: recovery.data[0]._id })).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
    expect(await stock(first._id)).toBe(5);
    expect(await StockMovement.countDocuments({ kind: 'Release', status: 'Applied' })).toBe(1);
    expect((await getCartView(owner)).items.map(item => item.quantity)).toEqual([2, 2]);
  });

  it('reports missing products and ambiguous historical variants while crediting other lines once', async () => {
    const [missing, available, varied] = await Promise.all([product(), product(), variants()]);
    const owner = customerId();
    await cart(owner, [
      { productId: missing._id, quantity: 1 }, { productId: available._id, quantity: 1 },
      { productId: varied._id, variantId: varied.variants[1]._id, quantity: 1 },
    ]);
    const order = await checkout(owner, payload());
    await Product.deleteOne({ _id: missing._id });
    await Product.updateOne({ _id: varied._id }, { $set: { 'variants.0.label': 'Large' } });
    await Order.updateOne({ _id: order._id }, { $unset: { 'items.2.variantId': '' } });
    const actor = customerId();
    await expect(rejectOrderPayment(String(order._id), actor)).resolves.toMatchObject({
      stockRestorationStatus: 'Pending', stockRestorationIssue: 'Line 1: Original product is missing', paymentStatus: 'Rejected',
    });
    const unresolved = await listOrdersAdmin({ page: 1, limit: 10, inventory: 'Restoration unresolved' });
    expect(unresolved.total).toBe(1);
    expect(await StockMovement.findById(`${order._id}:Restore:2`).lean()).toMatchObject({ status: 'Pending', issue: 'Ambiguous historical variant' });
    expect(await stock(available._id)).toBe(5);
    const retry = await updateOrderStatus(String(order._id), 'Cancelled', actor);
    expect(retry.stockRestorationStatus).toBe('Pending');
    expect(retry.statusHistory).toHaveLength(2);
    expect(await stock(available._id)).toBe(5);
    expect((await Product.findById(varied._id))!.variants.map(variant => variant.stock)).toEqual([1, 7]);
  });

  it('honors legacy receipts and resolves an unambiguous historical label after rename', async () => {
    const [varied, base] = await Promise.all([variants(), product()]);
    const owner = customerId();
    const small = varied.variants[0];
    await cart(owner, [{ productId: varied._id, variantId: small._id, quantity: 1 }, { productId: base._id, quantity: 1 }]);
    const order = await checkout(owner, payload());
    await updateProduct(varied.id, { inventoryRevision: 0, variants: varied.variants.map(variant => ({
      _id: String(variant._id), label: `Renamed ${variant.label}`, priceRegular: variant.priceRegular, priceDiscounted: variant.priceDiscounted,
    })) });
    await Order.updateOne({ _id: order._id }, { $unset: { 'items.0.variantId': '' } });
    await Product.updateOne({ _id: base._id }, { $inc: { stock: 1 }, $push: { stockRestorationReceipts: `${order._id}:1` } });
    await expect(updateOrderStatus(String(order._id), 'Cancelled', customerId())).resolves.toMatchObject({ stockRestorationStatus: 'Completed' });
    expect(await stock(base._id)).toBe(5);
    expect((await Product.findById(varied._id))!.variants.map(variant => variant.stock)).toEqual([1, 8]);
    expect(await StockMovement.countDocuments({ orderId: order._id, kind: 'Restore', status: 'Applied' })).toBe(2);
    expect((await Product.findById(base._id).select('+stockRestorationReceipts'))!.stockRestorationReceipts).toEqual([`${order._id}:1`]);
  });

  it('flags an existing campaign payment claim case-insensitively for staff review without changing either claim', async () => {
    const p = await product();
    const owner = customerId();
    await cart(owner, [{ productId: p._id, quantity: 1 }]);
    const input = payload('DUPLICATE-CROSS-FLOW');
    const appointment = await Appointment.collection.insertOne({
      campaignId: new Types.ObjectId(), paymentReference: input.paymentReference.toLowerCase(), paymentStatus: 'Verified', isActive: true,
    });
    const order = await checkout(owner, input);
    expect(await getOrderForStaffReview(String(order._id))).toMatchObject({ paymentReferenceNeedsReview: true, paymentStatus: 'Pending Verification' });
    expect((await Appointment.findById(appointment.insertedId).lean())?.paymentStatus).toBe('Verified');
    expect((await listOrdersForCustomer(owner, { page: 1, limit: 10 })).data[0]).not.toHaveProperty('paymentReferenceNeedsReview');
  });
});

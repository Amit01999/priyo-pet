import { afterEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Cart, Customer, Order, Product } from '../../src/models/index.js';
import { StockMovement } from '../../src/models/StockMovement.model.js';
import { ERROR_CODES } from '../../src/config/constants.js';
import * as notifications from '../../src/notifications/shopNotifications.js';
import {
  cancelOrderByCustomer, checkout, getOrderById, rejectOrderPayment, updateOrderStatus, verifyOrderPayment,
} from '../../src/services/order.service.js';
import { createTestAdmin } from '../helpers/factories.js';

const admin = String(new Types.ObjectId());
const shipping = {
  shippingName: 'Test Customer', shippingPhone: '01700000000',
  shippingAddress: 'Fixture street', shippingDistrict: 'Fixture district',
  paymentReference: 'TEST-SHOP-REFERENCE', paymentConfirmedByUser: true as const,
};
afterEach(() => { vi.restoreAllMocks(); });

async function fixture(productCount = 1, customerId = new Types.ObjectId()) {
  const products = await Product.create(Array.from({ length: productCount }, (_, i) => ({
    name: `Fixture Product ${i}`, slug: `fixture-product-${new Types.ObjectId()}`, stock: 3,
    priceRegular: 100, priceDiscounted: 90,
  })));
  const order = await Order.create({
    ...shipping, customerId,
    paymentReference: `TEST-SHOP-${new Types.ObjectId()}`,
    orderNumber: `TEST-${new Types.ObjectId()}`,
    items: products.map(product => ({
      productId: product._id, name: product.name, unitPriceRegular: 100,
      unitPriceDiscounted: 90, quantity: 2, lineTotal: 180,
    })),
    subtotal: productCount * 180, deliveryCharge: 0, total: productCount * 180, paymentAmount: productCount * 180,
    statusHistory: [{ status: 'Pending', changedBy: 'customer' }],
  });
  return { id: order.id, products, customerId: String(customerId) };
}

async function stock(productId: Types.ObjectId) {
  return (await Product.findById(productId).lean())?.stock;
}

function signal() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { open, wait };
}

// Park the first matching write before MongoDB executes it. The contender
// keeps its real database snapshot, then resumes against the committed state.
function pauseFirstWrite() {
  const reached = signal();
  const resume = signal();
  let paused = false;
  return {
    async pause() {
      if (paused) return;
      paused = true;
      reached.open();
      await resume.wait;
    },
    async waitFor(pending: Promise<unknown>) {
      await Promise.race([
        reached.wait,
        pending.then(() => { throw new Error('Operation returned before reaching the gated write'); }),
      ]);
    },
    resume: resume.open,
  };
}

function pauseFirstDecision() {
  const gate = pauseFirstWrite();
  const write = Order.collection.findOneAndUpdate.bind(Order.collection);
  vi.spyOn(Order.collection, 'findOneAndUpdate').mockImplementation(async (...args) => {
    if ('$push' in args[1]) await gate.pause();
    return write(...args);
  });
  return gate;
}

function pauseFirstCredit() {
  const gate = pauseFirstWrite();
  const write = Product.collection.updateOne.bind(Product.collection);
  const spy = vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
    if ('$inc' in args[1]) await gate.pause();
    return write(...args);
  });
  return { ...gate, restore: () => spy.mockRestore() };
}

function observe<T>(operation: Promise<T>) {
  return operation.then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error }));
}

function fixtureRecipient() {
  return Customer.create({
    name: 'Fixture Recipient', email: `recipient-${new Types.ObjectId()}@example.test`, passwordHash: 'unused-in-test',
  });
}

function restorationJournal(id: string) {
  return StockMovement.find({ orderId: id, kind: 'Restore' }).sort({ _id: 1 }).lean();
}

async function expectRestored(id: string, products: Types.ObjectId[]) {
  const journal = await restorationJournal(id);
  expect(journal.map(row => ({
    id: row._id, status: row.status, product: String(row.productId), issue: row.issue,
  }))).toEqual(products.map((product, line) => ({
    id: `${id}:Restore:${line}`, product: String(product), status: 'Applied', issue: undefined,
  })));
  expect(await Product.countDocuments({ _id: { $in: products }, inventoryOperation: { $exists: true } })).toBe(0);
}

function expectSameDecision(
  order: Awaited<ReturnType<typeof getOrderById>>,
  committed: Awaited<ReturnType<typeof getOrderById>>,
) {
  expect(order).toMatchObject({
    orderStatus: committed.orderStatus,
    paymentStatus: committed.paymentStatus,
    isActive: committed.isActive,
  });
  expect(order.verifiedBy).toEqual(committed.verifiedBy);
  expect(order.verifiedAt).toEqual(committed.verifiedAt);
  expect(order.paymentRejectionReason).toEqual(committed.paymentRejectionReason);
  expect(order.statusHistory).toEqual(committed.statusHistory);
}

describe('Phase 2A shop payments', () => {
  it('requires payment verification for approval and fulfillment, including historical unpaid orders', async () => {
    const { id } = await fixture();
    await expect(updateOrderStatus(id, 'Approved', admin)).rejects.toMatchObject({ statusCode: 400 });
    await Order.updateOne({ _id: id }, { orderStatus: 'Processing' });
    await expect(updateOrderStatus(id, 'Shipped', admin)).rejects.toMatchObject({ statusCode: 400 });
    await Order.updateOne({ _id: id }, { orderStatus: 'Shipped' });
    await expect(updateOrderStatus(id, 'Delivered', admin)).rejects.toMatchObject({ statusCode: 400 });
    await Order.updateOne({ _id: id }, { orderStatus: 'Pending' });

    const verified = await verifyOrderPayment(id, admin);
    expect(verified).toMatchObject({ orderStatus: 'Approved', paymentStatus: 'Verified', verifiedAt: expect.any(Date) });
    expect(String(verified.verifiedBy)).toBe(admin);
    expect(verified.statusHistory.at(-1)).toMatchObject({ status: 'Approved', changedBy: admin, at: verified.verifiedAt });
    for (const next of ['Processing', 'Shipped', 'Delivered'] as const) {
      await expect(updateOrderStatus(id, next, admin)).resolves.toMatchObject({ orderStatus: next, paymentStatus: 'Verified' });
    }
    await expect(updateOrderStatus(id, 'Cancelled', admin)).rejects.toMatchObject({ statusCode: 400 });
    expect((await getOrderById(id)).statusHistory.map(entry => entry.status)).toEqual([
      'Pending', 'Approved', 'Processing', 'Shipped', 'Delivered',
    ]);
  });

  it('verifies a historical approval without adding a second approval entry', async () => {
    const { id } = await fixture();
    await Order.updateOne({ _id: id }, {
      $set: { orderStatus: 'Approved' },
      $push: { statusHistory: { status: 'Approved', at: new Date(), changedBy: admin } },
    });
    const updated = await verifyOrderPayment(id, admin);
    expect(updated.paymentStatus).toBe('Verified');
    expect(updated.statusHistory.map(entry => entry.status)).toEqual(['Pending', 'Approved']);
  });

  it('commits only one approval and attempts one notification for concurrent verification despite mail failure', async () => {
    const recipient = await Customer.create({ name: 'Fixture Recipient', email: 'recipient@example.test', passwordHash: 'unused-in-test' });
    const { id } = await fixture(1, recipient._id);
    const send = vi.spyOn(notifications, 'sendOrderPaymentVerified').mockRejectedValue(new Error('Test SMTP failure'));
    const results = await Promise.allSettled([verifyOrderPayment(id, admin), verifyOrderPayment(id, admin)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await getOrderById(id)).toMatchObject({ orderStatus: 'Approved', paymentStatus: 'Verified' });
    expect((await getOrderById(id)).statusHistory).toHaveLength(2);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(verifyOrderPayment(id, admin)).rejects.toMatchObject({ statusCode: 409 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['rejection', 'customer cancellation'] as const)('resolves concurrent verification and %s once', async action => {
    const { id, products: [product], customerId } = await fixture();
    const results = await Promise.allSettled([
      verifyOrderPayment(id, admin),
      action === 'rejection' ? rejectOrderPayment(id, admin, 'Test reason') : cancelOrderByCustomer(customerId, id),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const saved = await getOrderById(id);
    expect(saved.statusHistory).toHaveLength(2);
    if (saved.orderStatus === 'Approved') {
      expect(saved.paymentStatus).toBe('Verified');
      expect(await stock(product._id)).toBe(3);
    } else {
      expect(saved.orderStatus).toBe('Cancelled');
      expect(saved.paymentStatus).toBe(action === 'rejection' ? 'Rejected' : 'Pending Verification');
      expect(await stock(product._id)).toBe(5);
    }
  });

  it('commits one rejection when both requests read pending verification before the first write', async () => {
    const customer = await fixtureRecipient();
    const { id, products: [product] } = await fixture(1, customer._id);
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);
    const gate = pauseFirstDecision();
    const contender = observe(rejectOrderPayment(id, String(new Types.ObjectId()), 'Other'));
    try {
      await gate.waitFor(contender);
      await expect(rejectOrderPayment(id, admin, 'Mismatch')).resolves.toMatchObject({ stockRestorationStatus: 'Completed' });
    } finally {
      gate.resume();
    }
    expect((await contender).error).toMatchObject({ statusCode: 409, errorCode: ERROR_CODES.WORKFLOW_CONFLICT });
    const saved = await getOrderById(id);
    expect(saved).toMatchObject({
      orderStatus: 'Cancelled', isActive: false, paymentStatus: 'Rejected', stockRestorationStatus: 'Completed',
      verifiedAt: expect.any(Date), paymentRejectionReason: 'Mismatch',
    });
    expect(String(saved.verifiedBy)).toBe(admin);
    expect(saved.statusHistory.map(entry => entry.status)).toEqual(['Pending', 'Cancelled']);
    expect(saved.statusHistory.at(-1)).toMatchObject({ at: saved.verifiedAt, status: 'Cancelled', changedBy: admin });
    expect(await stock(product._id)).toBe(5);
    await expect(rejectOrderPayment(id, admin)).rejects.toMatchObject({
      statusCode: 409, errorCode: ERROR_CODES.PAYMENT_ALREADY_RESOLVED,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await stock(product._id)).toBe(5);
    await expectRestored(id, [product._id]);
  });

  it.each(['before', 'after'] as const)('recovers cancellation when a stock write fails %s applying the credit', async failure => {
    const customer = await fixtureRecipient();
    const { id, products: [first, second] } = await fixture(2, customer._id);
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);
    const nativeUpdate = Product.collection.updateOne.bind(Product.collection);
    const update = vi.spyOn(Product.collection, 'updateOne').mockImplementation(async (...args) => {
      if (String(args[0]._id) === second.id) {
        if (failure === 'after') await nativeUpdate(...args);
        throw new Error('Test stock write failure');
      }
      return nativeUpdate(...args);
    });
    const partial = await rejectOrderPayment(id, admin, 'Test recovery');
    expect(partial).toMatchObject({
      stockRestorationStatus: 'Pending', stockRestorationIssue: 'Stock write interrupted. Retry restoration.',
      orderStatus: 'Cancelled', paymentStatus: 'Rejected', paymentRejectionReason: 'Test recovery',
      verifiedAt: expect.any(Date), isActive: false,
    });
    expect(String(partial.verifiedBy)).toBe(admin);
    expect(partial.statusHistory.at(-1)).toMatchObject({ at: partial.verifiedAt, status: 'Cancelled', changedBy: admin });
    expect(await stock(first._id)).toBe(5);
    expect(await stock(second._id)).toBe(failure === 'after' ? 5 : 3);
    expect((await restorationJournal(id)).map(row => row.status)).toEqual(['Applied', 'Pending']);
    const receipt = await Product.findById(second._id).select('+inventoryOperation').lean();
    expect(receipt?.inventoryOperation).toBe(failure === 'after' ? `${id}:Restore:1` : undefined);

    update.mockRestore();
    const reviewer = String(new Types.ObjectId());
    const recovered = await Promise.all([rejectOrderPayment(id, reviewer, 'Different reason'), updateOrderStatus(id, 'Cancelled', reviewer)]);
    for (const result of recovered) expectSameDecision(result, partial);
    const saved = await getOrderById(id);
    expectSameDecision(saved, partial);
    expect(saved.stockRestorationStatus).toBe('Completed');
    expect(saved.stockRestorationIssue).toBeUndefined();
    expect(await stock(first._id)).toBe(5);
    expect(await stock(second._id)).toBe(5);
    expect(saved.statusHistory).toHaveLength(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ _id: partial._id }), expect.anything(), 'Test recovery');
    await expectRestored(id, [first._id, second._id]);
  });

  it('restores the exact snapshotted variant after its label changes', async () => {
    const customer = await Customer.create({ name: 'Variant Customer', email: 'variant@example.test', passwordHash: 'unused-in-test' });
    const product = await Product.create({
      name: 'Test Collar', slug: 'phase-2a-collar', hasVariants: true,
      variants: [{ label: 'Medium', stock: 5, priceRegular: 100, priceDiscounted: 90 }],
    });
    const variantId = product.variants[0]._id;
    await Cart.create({ customerId: customer._id, items: [{ productId: product._id, variantId, quantity: 2 }] });
    const order = await checkout(customer.id, shipping);
    expect(String(order.items[0].variantId)).toBe(String(variantId));
    await Product.updateOne({ _id: product._id, 'variants._id': variantId }, { $set: { 'variants.$.label': 'Renamed' } });
    await rejectOrderPayment(String(order._id), admin);
    expect(await Product.findById(product._id).lean()).toMatchObject({ stock: 0, variants: [{ label: 'Renamed', stock: 5 }] });
  });

  it('does not guess at removed historical variants', async () => {
    const { id, products: [product] } = await fixture();
    await Order.updateOne({ _id: id }, { $set: { 'items.0.variantLabel': 'Missing' } });
    await expect(rejectOrderPayment(id, admin)).resolves.toMatchObject({ stockRestorationStatus: 'Pending' });
    expect(await stock(product._id)).toBe(3);
  });

  it('keeps verified payment audit after cancellation and keeps customer cancellation limited to owned pending orders', async () => {
    const { id, customerId, products: [product] } = await fixture();
    await expect(cancelOrderByCustomer(String(new Types.ObjectId()), id)).rejects.toMatchObject({ statusCode: 404 });
    const verified = await verifyOrderPayment(id, admin);
    await expect(cancelOrderByCustomer(customerId, id)).rejects.toMatchObject({ statusCode: 409 });
    const cancelled = await updateOrderStatus(id, 'Cancelled', admin);
    expect(cancelled).toMatchObject({
      orderStatus: 'Cancelled', paymentStatus: 'Verified', verifiedAt: verified.verifiedAt,
      verifiedBy: verified.verifiedBy, stockRestorationStatus: 'Completed',
    });
    expect(await stock(product._id)).toBe(5);
  });

  it('leaves order, history and stock unchanged when the payment decision write fails', async () => {
    const { id, products: [product] } = await fixture();
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected');
    vi.spyOn(Order.collection, 'findOneAndUpdate').mockRejectedValueOnce(new Error('Test order write failure'));
    await expect(rejectOrderPayment(id, admin)).rejects.toThrow('Test order write failure');
    const order = await getOrderById(id);
    expect(order).toMatchObject({ paymentStatus: 'Pending Verification', orderStatus: 'Pending' });
    expect(order.statusHistory).toHaveLength(1);
    expect(await stock(product._id)).toBe(3);
    expect(send).not.toHaveBeenCalled();
  });

  it('enforces invoice eligibility for staff and ownership for customers and retains a paid cancellation invoice', async () => {
    const app = createApp();
    async function register(email: string) {
      const result = await request(app).post('/api/customer/auth/register')
        .send({ email, name: 'Invoice Fixture', password: 'FixturePassword123!' }).expect(201);
      return { id: result.body.data.customer.id, auth: `Bearer ${result.body.data.accessToken}` };
    }
    const owner = await register('owner-invoice@example.test');
    const other = await register('other-invoice@example.test');
    const staff = await createTestAdmin();
    const login = await request(app).post('/api/admin/auth/login')
      .send({ email: staff.email, password: staff.password }).expect(200);
    const staffAuth = `Bearer ${login.body.data.accessToken}`;
    const { id } = await fixture(1, new Types.ObjectId(owner.id));
    const customerInvoice = `/api/customer/orders/${id}/invoice.pdf`;
    const adminInvoice = `/api/admin/shop/orders/${id}/invoice.pdf`;
    await request(app).get(customerInvoice).expect(401);
    await request(app).get(adminInvoice).set('Authorization', owner.auth).expect(401);
    await request(app).get(customerInvoice).set('Authorization', owner.auth).expect(403);
    await request(app).get(adminInvoice).set('Authorization', staffAuth).expect(403);
    await request(app).get('/api/admin/shop/orders/invalid/invoice.pdf').set('Authorization', staffAuth).expect(404);
    await request(app).patch(`/api/admin/shop/orders/${id}/verify-payment`).set('Authorization', staffAuth).expect(200);
    await request(app).get(customerInvoice).set('Authorization', other.auth).expect(404);
    await request(app).get(customerInvoice).set('Authorization', owner.auth).expect('Content-Type', /application\/pdf/).expect(200);
    await request(app).get(adminInvoice).set('Authorization', staffAuth).expect('Content-Type', /application\/pdf/).expect(200);
    await updateOrderStatus(id, 'Cancelled', staff.admin.id);
    await request(app).get(customerInvoice).set('Authorization', owner.auth).expect('Content-Type', /application\/pdf/).expect(200);
  });
});

describe('Payment rejection concurrency and recovery', () => {
  const reviewer = String(new Types.ObjectId());

  it('preserves one business decision when both rejection calls complete, in 20 controlled races', async () => {
    const recipient = await fixtureRecipient();
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);

    for (let repetition = 1; repetition <= 20; repetition++) {
      const { id, products: [product] } = await fixture(1, recipient._id);
      const gate = pauseFirstCredit();
      const decision = observe(rejectOrderPayment(id, admin, `Original decision ${repetition}`));
      try {
        await gate.waitFor(decision);
        const pending = await getOrderById(id);
        expect(pending).toMatchObject({
          orderStatus: 'Cancelled', paymentStatus: 'Rejected', isActive: false, stockRestorationStatus: 'Pending',
          paymentRejectionReason: `Original decision ${repetition}`, verifiedAt: expect.any(Date),
        });
        expect(String(pending.verifiedBy)).toBe(admin);
        expect(pending.statusHistory.map(entry => entry.status)).toEqual(['Pending', 'Cancelled']);
        expect(pending.statusHistory.at(-1)).toMatchObject({ at: pending.verifiedAt, changedBy: admin });
        expect(await stock(product._id)).toBe(3);
        expect(await restorationJournal(id)).toMatchObject([{ _id: `${id}:Restore:0`, status: 'Pending' }]);

        const resumed = await rejectOrderPayment(id, reviewer, 'Ignored retry reason');
        expect(resumed.stockRestorationStatus).toBe('Completed');
        expectSameDecision(resumed, pending);
        expect(send).toHaveBeenCalledTimes(repetition - 1);

        gate.resume();
        const result = await decision;
        expect(result.error).toBeUndefined();
        expect(result.value?.stockRestorationStatus).toBe('Completed');
        const saved = await getOrderById(id);
        expectSameDecision(saved, pending);
        expect(saved.stockRestorationStatus).toBe('Completed');
        expect(saved.stockRestorationIssue).toBeUndefined();
        expect(await stock(product._id)).toBe(5);
        await expectRestored(id, [product._id]);
        await expect(rejectOrderPayment(id, reviewer)).rejects.toMatchObject({
          statusCode: 409, errorCode: ERROR_CODES.PAYMENT_ALREADY_RESOLVED,
        });
        expect(await stock(product._id)).toBe(5);
        expect(send).toHaveBeenCalledTimes(repetition);
        expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ _id: pending._id }), expect.anything(), pending.paymentRejectionReason);
      } finally {
        gate.resume();
        await decision;
        gate.restore();
      }
    }
  }, 90000);

  it.each([
    ['rejection', 'customer cancellation'],
    ['customer cancellation', 'rejection'],
    ['rejection', 'staff cancellation'],
    ['staff cancellation', 'rejection'],
    ['rejection', 'verification'],
    ['verification', 'rejection'],
  ] as const)('preserves %s when a concurrent %s writes from a stale snapshot', async (winner, loser) => {
    const customer = await fixtureRecipient();
    const { id, products: [product], customerId } = await fixture(1, customer._id);
    const rejected = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);
    const verified = vi.spyOn(notifications, 'sendOrderPaymentVerified').mockResolvedValue(undefined);
    const actions = {
      rejection: () => rejectOrderPayment(id, admin, 'First decision'),
      'customer cancellation': () => cancelOrderByCustomer(customerId, id),
      'staff cancellation': () => updateOrderStatus(id, 'Cancelled', reviewer),
      verification: () => verifyOrderPayment(id, reviewer),
    };
    const gate = pauseFirstDecision();
    const stale = observe(actions[loser]());
    try {
      await gate.waitFor(stale);
      const committed = await actions[winner]();
      gate.resume();
      expect((await stale).error).toMatchObject({ statusCode: 409, errorCode: ERROR_CODES.WORKFLOW_CONFLICT });

      const saved = await getOrderById(id);
      expectSameDecision(saved, committed);
      const paymentStatus = winner === 'verification' ? 'Verified' : winner === 'rejection' ? 'Rejected' : 'Pending Verification';
      const orderStatus = winner === 'verification' ? 'Approved' : 'Cancelled';
      const changedBy = winner === 'rejection' ? admin : winner === 'customer cancellation' ? 'customer' : reviewer;
      expect(saved).toMatchObject({ orderStatus, paymentStatus, isActive: winner === 'verification' });
      expect(saved.statusHistory.map(entry => entry.status)).toEqual(['Pending', orderStatus]);
      expect(saved.statusHistory.at(-1)).toMatchObject({ status: orderStatus, changedBy });
      expect(saved.paymentRejectionReason).toBe(winner === 'rejection' ? 'First decision' : undefined);
      if (winner === 'rejection' || winner === 'verification') {
        expect(String(saved.verifiedBy)).toBe(changedBy);
        expect(saved.verifiedAt).toEqual(saved.statusHistory.at(-1)?.at);
        await expect(rejectOrderPayment(id, reviewer)).rejects.toMatchObject({ errorCode: ERROR_CODES.PAYMENT_ALREADY_RESOLVED });
      } else {
        expect(saved.verifiedBy).toBeUndefined();
        expect(saved.verifiedAt).toBeUndefined();
      }
      expect(rejected).toHaveBeenCalledTimes(winner === 'rejection' ? 1 : 0);
      expect(verified).toHaveBeenCalledTimes(winner === 'verification' ? 1 : 0);
      if (winner === 'verification') {
        expect(await stock(product._id)).toBe(3);
        expect(saved.stockRestorationStatus).toBeUndefined();
        expect(await restorationJournal(id)).toEqual([]);
      } else {
        expect(await stock(product._id)).toBe(5);
        expect(saved.stockRestorationStatus).toBe('Completed');
        await expectRestored(id, [product._id]);
      }
    } finally {
      gate.resume();
      await stale;
    }
  });

  it('recovers after losing the acknowledgement of the cancellation write', async () => {
    const customer = await fixtureRecipient();
    const { id, products: [product] } = await fixture(1, customer._id);
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);
    const write = Order.collection.findOneAndUpdate.bind(Order.collection);
    vi.spyOn(Order.collection, 'findOneAndUpdate').mockImplementationOnce(async (...args) => {
      await write(...args);
      throw new Error('Simulated lost cancellation acknowledgement');
    });
    await expect(rejectOrderPayment(id, admin, 'Original decision')).rejects.toThrow('Simulated lost cancellation acknowledgement');
    const pending = await getOrderById(id);
    expect(pending).toMatchObject({
      orderStatus: 'Cancelled', isActive: false, paymentStatus: 'Rejected', stockRestorationStatus: 'Pending',
      verifiedAt: expect.any(Date), paymentRejectionReason: 'Original decision',
    });
    expect(String(pending.verifiedBy)).toBe(admin);
    expect(pending.statusHistory.map(entry => entry.status)).toEqual(['Pending', 'Cancelled']);
    expect(pending.statusHistory.at(-1)).toMatchObject({ at: pending.verifiedAt, changedBy: admin });
    expect(await stock(product._id)).toBe(3);
    expect(await restorationJournal(id)).toEqual([]);
    expect(send).not.toHaveBeenCalled();

    const recovered = await rejectOrderPayment(id, reviewer, 'Ignored retry reason');
    expect(recovered.stockRestorationStatus).toBe('Completed');
    expectSameDecision(await getOrderById(id), pending);
    await expect(rejectOrderPayment(id, reviewer)).rejects.toMatchObject({ errorCode: ERROR_CODES.PAYMENT_ALREADY_RESOLVED });
    expect(await stock(product._id)).toBe(5);
    await expectRestored(id, [product._id]);
    expect(send).not.toHaveBeenCalled();
  });

  it('preserves authorization and credits only the original products and variants during an overlapping API retry', async () => {
    const app = createApp();
    async function customer(email: string) {
      const response = await request(app).post('/api/customer/auth/register')
        .send({ email, name: 'Order Fixture', password: 'FixturePassword123!' }).expect(201);
      return { auth: `Bearer ${response.body.data.accessToken}`, id: new Types.ObjectId(response.body.data.customer.id) };
    }
    async function staff(email: string, role: 'admin' | 'superadmin') {
      const account = await createTestAdmin({ email, role });
      const response = await request(app).post('/api/admin/auth/login')
        .send({ email, password: account.password }).expect(200);
      return { auth: `Bearer ${response.body.data.accessToken}`, id: account.admin.id };
    }
    const owner = await customer('restore-owner@example.test');
    const other = await customer('restore-other@example.test');
    const decisionMaker = await staff('restore-decision@example.test', 'superadmin');
    const recoveryOperator = await staff('restore-operator@example.test', 'admin');
    const { id, products: [base] } = await fixture(1, owner.id);
    const variants = await Product.create({
      name: 'Fixture Collar', slug: 'fixture-collar-recovery', hasVariants: true,
      variants: [
        { label: 'Small', stock: 2, priceRegular: 100, priceDiscounted: 90 },
        { label: 'Large', stock: 4, priceRegular: 100, priceDiscounted: 90 },
        { label: 'Unused', stock: 8, priceRegular: 100, priceDiscounted: 90 },
      ],
    });
    const variantLines = [1, 3].map((quantity, index) => ({
      productId: variants._id, variantId: variants.variants[index]._id, variantLabel: variants.variants[index].label,
      name: variants.name, unitPriceRegular: 100, unitPriceDiscounted: 90, quantity, lineTotal: quantity * 90,
    }));
    await Order.updateOne({ _id: id }, {
      $push: { items: { $each: variantLines } },
      $inc: { subtotal: 360, total: 360, paymentAmount: 360 },
    });
    const send = vi.spyOn(notifications, 'sendOrderPaymentRejected').mockResolvedValue(undefined);
    const reject = `/api/admin/shop/orders/${id}/reject-payment`;
    const cancel = `/api/customer/orders/${id}/cancel`;
    const gate = pauseFirstCredit();
    const decision = observe(request(app).patch(reject).set('Authorization', decisionMaker.auth)
      .send({ reason: 'Original decision' }).expect(200).then(response => response));
    try {
      await gate.waitFor(decision);
      const pending = await getOrderById(id);
      expect(pending).toMatchObject({
        orderStatus: 'Cancelled', paymentStatus: 'Rejected', stockRestorationStatus: 'Pending',
        verifiedAt: expect.any(Date), paymentRejectionReason: 'Original decision',
      });
      expect(String(pending.verifiedBy)).toBe(decisionMaker.id);
      expect(pending.statusHistory.map(entry => entry.status)).toEqual(['Pending', 'Cancelled']);
      expect(pending.statusHistory.at(-1)).toMatchObject({ at: pending.verifiedAt, changedBy: decisionMaker.id });

      await request(app).patch(reject).send({ reason: 'Unauthenticated' }).expect(401);
      await request(app).patch(reject).set('Authorization', owner.auth).send({ reason: 'Wrong identity' }).expect(401);
      await request(app).patch(cancel).set('Authorization', recoveryOperator.auth).expect(401);
      await request(app).patch(cancel).set('Authorization', other.auth).expect(404);
      await request(app).patch(cancel).set('Authorization', owner.auth).expect(409);
      expect(await stock(base._id)).toBe(3);
      expect(send).not.toHaveBeenCalled();

      const recovery = await request(app).patch(reject).set('Authorization', recoveryOperator.auth)
        .send({ reason: 'Ignored retry reason' }).expect(200);
      const expectedData = {
        orderStatus: 'Cancelled', paymentStatus: 'Rejected', stockRestorationStatus: 'Completed',
        verifiedBy: decisionMaker.id, verifiedAt: pending.verifiedAt?.toISOString(), paymentRejectionReason: 'Original decision',
      };
      expect(recovery.body).toMatchObject({ success: true, data: expectedData });
      expect(send).not.toHaveBeenCalled();
      gate.resume();
      const original = await decision;
      expect(original.error).toBeUndefined();
      expect(original.value?.body).toMatchObject({ success: true, data: expectedData });
      const replay = await request(app).patch(reject).set('Authorization', recoveryOperator.auth).send({}).expect(409);
      expect(replay.body.errorCode).toBe(ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
      expectSameDecision(await getOrderById(id), pending);
      expect(await stock(base._id)).toBe(5);
      expect(await Product.findById(variants._id).lean()).toMatchObject({
        stock: 0,
        variants: variants.variants.map((variant, index) => ({ _id: variant._id, stock: [3, 7, 8][index] })),
      });
      await expectRestored(id, [base._id, variants._id, variants._id]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ _id: pending._id }), expect.anything(), 'Original decision',
      );
    } finally {
      gate.resume();
      await decision;
    }
  });
});

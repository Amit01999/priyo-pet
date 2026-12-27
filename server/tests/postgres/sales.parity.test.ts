import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { asyncHandler } from '../../src/middlewares/asyncHandler.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { requireAuth } from '../../src/middlewares/requireAuth.js';
import { requireCustomerAuth } from '../../src/middlewares/requireCustomerAuth.js';
import { Customer } from '../../src/models/Customer.model.js';
import { Admin } from '../../src/models/Admin.model.js';
import { Product } from '../../src/models/Product.model.js';
import { Cart } from '../../src/models/Cart.model.js';
import { Order } from '../../src/models/Order.model.js';
import { StockMovement } from '../../src/models/StockMovement.model.js';
import { ShopSettings } from '../../src/models/ShopSettings.model.js';
import * as customerController from '../../src/controllers/order.controller.js';
import * as staffController from '../../src/controllers/adminShopOrder.controller.js';
import * as dashboard from '../../src/controllers/adminShopDashboard.controller.js';
import * as directory from '../../src/controllers/adminCustomer.controller.js';
import * as mongoStaff from '../../src/services/auth.service.js';
import * as mongoCustomer from '../../src/services/customerAuth.service.js';
import { Unauthorized } from '../../src/errors/httpErrors.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { importCommerceFixture } from '../../src/db/postgres/commerce/legacy.js';
import { customerCommerce } from '../../src/db/postgres/commerce/customer.js';
import { createSalesFixture, submission, type SalesFixture } from './salesFixture.js';

vi.mock('../../src/config/env.js', async () => {
  const { randomBytes } = await import('node:crypto');
  return { isTest: true, isProduction: false, env: { JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
    JWT_ACCESS_EXPIRES_IN: '15m', REFRESH_TOKEN_EXPIRES_IN_DAYS: 7 } };
});
vi.mock('../../src/notifications/shopNotifications.js', () => ({ sendOrderReceived: vi.fn(),
  sendOrderPaymentVerified: vi.fn(), sendOrderPaymentRejected: vi.fn() }));

let f: SalesFixture;
let mongo: MongoMemoryServer | undefined;
let legacy: express.Express;
let postgres: express.Express;
let legacyToken: { staff: string; customer: string };
let sqlToken: { staff: string; customer: string };
const productId = makePublicId();
const at = new Date('2024-12-06T12:34:56Z');

function mountSql() {
  const app = express().use(express.json());
  const customers = customerCommerce(f.repo, f.reads.customerSummary);
  function route(method: 'get' | 'post' | 'patch', path: string, realm: 'staff' | 'customer',
    task: (actor: { realm: typeof realm; accountId: string }, req: express.Request) => Promise<unknown>, message?: string, status = 200) {
    app[method](path, asyncHandler(async (req, res) => {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!token) throw Unauthorized('Missing access token');
      const user = await f.identity.auth.authenticate(realm, token);
      const account = await f.identity.repository.read.findAccount({ realm, publicId: user.id });
      if (!account) throw Unauthorized();
      const data = await task({ realm, accountId: account.id }, req);
      res.status(status).json({ success: true, ...(message ? { message } : {}), data });
    }));
  }
  route('post', '/orders', 'customer', (actor, req) => f.checkout.submit(actor, req.body), 'Order placed', 201);
  route('get', '/orders', 'customer', (actor, req) => f.reads.myOrders(actor, req.query));
  route('get', '/orders/summary', 'customer', (actor) => f.reads.mySummary(actor));
  route('get', '/orders/:id', 'customer', (actor, req) => f.reads.detail(actor, req.params.id));
  route('patch', '/orders/:id/cancel', 'customer', (actor, req) => f.workflow.cancel(actor, req.params.id), 'Order cancelled');
  route('get', '/orders/:id/invoice.pdf', 'customer', (actor, req) => f.reads.invoice(actor, req.params.id));
  route('get', '/staff/orders', 'staff', (actor, req) => f.reads.staffOrders(actor, req.query));
  route('get', '/staff/orders/:id', 'staff', (actor, req) => f.reads.staffDetail(actor, req.params.id));
  route('patch', '/staff/orders/:id/verify', 'staff', (actor, req) => f.workflow.verify(actor, req.params.id), 'Payment verified, order approved');
  route('patch', '/staff/orders/:id/reject', 'staff', (actor, req) => f.workflow.reject(actor, req.params.id, req.body), 'Payment rejected, order cancelled');
  route('patch', '/staff/orders/:id/status', 'staff', (actor, req) => f.workflow.status(actor, req.params.id, req.body), 'Order status updated');
  route('get', '/staff/customers/:id', 'staff', (actor, req) => customers.detail(actor, req.params.id));
  route('get', '/staff/dashboard', 'staff', (actor) => f.reads.dashboard(actor));
  return app.use(errorHandler);
}

beforeAll(async () => {
  f = await createSalesFixture();
  mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' }, binary: { version: '7.0.24' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Admin.init(), Customer.init(), Order.init(), Product.init(), StockMovement.init(), Cart.init(), ShopSettings.init()]);
  const customer = await f.identity.repository.read.findAccount({ realm: 'customer', publicId: f.owner.publicId });
  await Customer.create({ _id: f.owner.publicId, name: customer?.name, email: f.owner.email, passwordHash: f.hash,
    createdAt: customer?.createdAt, updatedAt: customer?.updatedAt });
  await Admin.create({ _id: f.staff.publicId, email: f.staff.email, name: 'Fixture Operator', passwordHash: f.hash, role: 'admin' });
  const product = { _id: productId, name: 'Order parity product', slug: 'order-parity-product', stock: 50, priceRegular: 20,
    priceDiscounted: 14.5, hasVariants: false, isEnabled: true, images: [], createdAt: at, updatedAt: at };
  const settings = { _id: makePublicId(), deliveryChargeBdt: 60, createdAt: at, updatedAt: at };
  await importCommerceFixture(f.repo, f.identity.repository, { products: [product], settings: [settings] });
  await Product.create(product);
  await ShopSettings.create(settings);
  const [a, b, c, d] = await Promise.all([mongoStaff.login(f.staff.email, f.password), mongoCustomer.login(f.owner.email, f.password),
    f.identity.auth.login('staff', f.staff.email, f.password), f.identity.auth.login('customer', f.owner.email, f.password)]);
  if (!('accessToken' in c) || !('accessToken' in d)) throw new Error('Fixture login needs a usable session');
  legacyToken = { staff: a.accessToken, customer: b.accessToken };
  sqlToken = { staff: c.accessToken, customer: d.accessToken };

  legacy = express().use(express.json());
  legacy.post('/orders', requireCustomerAuth, customerController.checkout);
  legacy.get('/orders', requireCustomerAuth, customerController.listMyOrders);
  legacy.get('/orders/summary', requireCustomerAuth, customerController.getMyOrderSummary);
  legacy.get('/orders/:id', requireCustomerAuth, customerController.getMyOrder);
  legacy.patch('/orders/:id/cancel', requireCustomerAuth, customerController.cancelMyOrder);
  legacy.get('/orders/:id/invoice.pdf', requireCustomerAuth, customerController.getMyInvoicePdf);
  legacy.get('/staff/orders', requireAuth, staffController.list);
  legacy.get('/staff/orders/:id', requireAuth, staffController.getById);
  legacy.patch('/staff/orders/:id/verify', requireAuth, staffController.verifyPayment);
  legacy.patch('/staff/orders/:id/reject', requireAuth, staffController.rejectPayment);
  legacy.patch('/staff/orders/:id/status', requireAuth, staffController.updateStatus);
  legacy.get('/staff/customers/:id', requireAuth, directory.getById);
  legacy.get('/staff/dashboard', requireAuth, dashboard.getStats);
  legacy.use(errorHandler);
  postgres = mountSql();
}, 60_000);

afterAll(async () => {
  try { await mongoose.disconnect(); await mongo?.stop(); } finally { await f?.dispose(); }
});

const bearer = (token: string) => `Bearer ${token}`;
function view(body: Record<string, unknown>) {
  const { orderNumber, _id, createdAt, updatedAt, verifiedAt, checkoutState, ...order } = body;
  expect(_id).toMatch(/^[a-f\d]{24}$/);
  expect(orderNumber).toMatch(/^PP-\d{8}-[A-F\d]{10}$/);
  expect(new Date(String(createdAt)).toISOString()).toBe(createdAt);
  expect(new Date(String(updatedAt)).toISOString()).toBe(updatedAt);
  if (verifiedAt) expect(new Date(String(verifiedAt)).toISOString()).toBe(verifiedAt);
  if (checkoutState) expect(checkoutState).toBe('Completed');
  return { total: order.total, subtotal: order.subtotal, deliveryCharge: order.deliveryCharge, paymentAmount: order.paymentAmount,
    orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, customerId: order.customerId,
    paymentReference: order.paymentReference, verifiedBy: order.verifiedBy, paymentRejectionReason: order.paymentRejectionReason,
    stockRestorationStatus: order.stockRestorationStatus };
}

async function submit() {
  await Cart.findOneAndUpdate({ customerId: f.owner.publicId }, { $set: { items: [{ productId, quantity: 2, lineId: makePublicId() }] } }, { upsert: true });
  await f.cart.add(f.owner, { productId, quantity: 2 });
  const input = submission();
  const a = await request(legacy).post('/orders').set('Authorization', bearer(legacyToken.customer)).send(input).expect(201);
  const b = await request(postgres).post('/orders').set('Authorization', bearer(sqlToken.customer)).send(input).expect(201);
  expect([b.body.success, b.body.message, view(b.body.data)]).toEqual([a.body.success, a.body.message, view(a.body.data)]);
  return [a.body.data._id as string, b.body.data._id as string];
}

async function pair(method: 'get' | 'patch' | 'post', role: 'customer' | 'staff', paths: [string, string], status: number, input?: unknown) {
  const a = request(legacy)[method](paths[0]).set('Authorization', bearer(legacyToken[role]));
  const b = request(postgres)[method](paths[1]).set('Authorization', bearer(sqlToken[role]));
  if (input !== undefined) { a.send(input as object); b.send(input as object); }
  return Promise.all([a.expect(status), b.expect(status)]);
}

it('compares checkout, scoped order reads, pending invoice denial, approval, shipping and delivery', async () => {
  const ids = await submit();
  const customerPaths: [string, string] = [`/orders/${ids[0]}`, `/orders/${ids[1]}`];
  const staffPaths: [string, string] = [`/staff/orders/${ids[0]}`, `/staff/orders/${ids[1]}`];
  const [a, b] = await pair('get', 'customer', customerPaths, 200);
  expect(view(b.body.data)).toEqual(view(a.body.data));
  const [ad, bd] = await pair('get', 'staff', staffPaths, 200);
  expect(bd.body.data.paymentReferenceNeedsReview).toBe(ad.body.data.paymentReferenceNeedsReview);
  const invoices: [string, string] = [`${customerPaths[0]}/invoice.pdf`, `${customerPaths[1]}/invoice.pdf`];
  await pair('get', 'customer', invoices, 403);
  await pair('patch', 'staff', [`${staffPaths[0]}/status`, `${staffPaths[1]}/status`], 400, { orderStatus: 'Processing' });
  const [approved, approvedSQL] = await pair('patch', 'staff', [`${staffPaths[0]}/verify`, `${staffPaths[1]}/verify`], 200, {});
  expect(view(approvedSQL.body.data)).toEqual(view(approved.body.data));
  const [pdf, invoice] = await pair('get', 'customer', invoices, 200);
  expect(pdf.headers['content-type']).toMatch('application/pdf');
  expect(view(invoice.body.data.order)).toEqual(view(approvedSQL.body.data));
  for (const orderStatus of ['Processing', 'Shipped', 'Delivered']) {
    const [first, second] = await pair('patch', 'staff', [`${staffPaths[0]}/status`, `${staffPaths[1]}/status`], 200, { orderStatus });
    expect(view(second.body.data)).toEqual(view(first.body.data));
  }
});

it('compares cancellation, payment rejection, private summaries, dashboard and quantity effects', async () => {
  const rejected = await submit();
  const [a, b] = await pair('patch', 'staff', [`/staff/orders/${rejected[0]}/reject`, `/staff/orders/${rejected[1]}/reject`], 200, { reason: 'Synthetic test' });
  expect(view(b.body.data)).toEqual(view(a.body.data));
  const cancelled = await submit();
  const [c, d] = await pair('patch', 'customer', [`/orders/${cancelled[0]}/cancel`, `/orders/${cancelled[1]}/cancel`], 200);
  expect(view(d.body.data)).toEqual(view(c.body.data));
  expect(await f.stock(productId)).toBe((await Product.findById(productId).lean())?.stock);
  for (const path of ['/orders/summary', '/staff/dashboard']) {
    const [first, second] = await pair('get', path.startsWith('/staff') ? 'staff' : 'customer', [path, path], 200);
    expect(second.body.data).toEqual(first.body.data);
  }
  const [listA, listB] = await pair('get', 'customer', ['/orders?page=2&limit=1', '/orders?page=2&limit=1'], 200);
  expect(listB.body.data).toMatchObject({ total: listA.body.data.total, totalPages: listA.body.data.totalPages, page: 2 });
  const path = `/staff/customers/${f.owner.publicId}`;
  const [directoryA, directoryB] = await pair('get', 'staff', [path, path], 200);
  expect(directoryB.body.data.stats).toEqual(directoryA.body.data.stats);
  const [staffList, pgList] = await pair('get', 'staff', ['/staff/orders?paymentStatus=Rejected', '/staff/orders?paymentStatus=Rejected'], 200);
  expect(pgList.body.data.total).toBe(staffList.body.data.total);
});

it('compares schema validation and guards against cross-realm requests in both adapters', async () => {
  const [a, b] = await pair('post', 'customer', ['/orders', '/orders'], 400, {});
  expect(b.body.errorCode).toBe(a.body.errorCode);
  const [c, d] = await pair('get', 'customer', ['/staff/orders', '/staff/orders'], 401);
  expect(d.body.errorCode).toBe(c.body.errorCode);
});

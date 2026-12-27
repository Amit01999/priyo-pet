import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import * as models from '../../src/models/index.js';
import { OperationGuard } from '../../src/models/OperationGuard.model.js';
import { ProductImageAsset } from '../../src/models/ProductImageAsset.model.js';
import { StockMovement } from '../../src/models/StockMovement.model.js';
import { importSalesFixture } from '../../src/db/postgres/sales/legacy.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { defineSalesTables } from '../../src/db/postgres/sales/schema.js';
import { createCampaign5Fixture, inputFor, nonce, type Campaign5Fixture } from './campaign5Fixture.js';
import { contractPair, postgresContractApp } from './contractHttp.js';
import { mountedRoutes } from './contractRouteInventory.js';
import { submission } from './salesFixture.js';

const mock = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), notify: vi.fn() }));
vi.mock('../../src/config/env.js', async () => {
  const { randomBytes } = await import('node:crypto');
  return { isTest: true, isProduction: false, env: { JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
    JWT_ACCESS_EXPIRES_IN: '15m', REFRESH_TOKEN_EXPIRES_IN_DAYS: 7, FRONTEND_URL: 'http://127.0.0.1:3000',
    BKASH_MERCHANT_NUMBER: '01700000000', CLOUDINARY_CLOUD_NAME: 'synthetic-contract' } };
});
vi.mock('../../src/utils/cloudinary.js', () => ({ uploadImageBuffer: mock.upload, confirmImageRemoval: mock.remove }));
vi.mock('../../src/notifications/index.js', () => ({ notificationProvider: {
  sendBookingConfirmation: mock.notify, sendStatusChange: mock.notify, sendPaymentVerified: mock.notify,
  sendPaymentRejected: mock.notify,
} }));
vi.mock('../../src/notifications/shopNotifications.js', () => ({
  sendOrderReceived: mock.notify, sendOrderPaymentVerified: mock.notify, sendOrderPaymentRejected: mock.notify,
}));

const shop = '/api/admin/shop';
const publicShop = '/api/public/shop';
const orders = '/api/customer/orders';
const cart = '/api/customer/cart';
const date = '2042-05-15';
const campaign = '/api/admin/campaigns/contract-campaign';
const publicCampaign = '/api/public/campaigns/contract-campaign';
const proofKey = 'priyopet/products/synthetic-contract-draft';
const proofUrl = 'https://res.cloudinary.com/synthetic-contract/image/upload/v1/' + proofKey + '.png';
const draft = { url: proofUrl, publicId: proofKey };
let f: Campaign5Fixture;
let mongo: MongoMemoryServer | undefined;
let apps: [Express, Express];
let pair: ReturnType<typeof contractPair>;
let staff: [string, string];
let member: [string, string];
let another: [string, string];
const stage = vi.fn(async () => 'fixture-proof');
const remove = vi.fn<[], Promise<'failed' | 'removed'>>(async () => 'removed');

function samples(name: string, body: Buffer) {
  if (process.env.PRIYOPET_WRITE_CONTRACT_ARTIFACTS !== '1') return Promise.resolve();
  const directory = new URL('../../../docs/upgrade/phase-03b-06a/artifacts/', import.meta.url);
  return mkdir(directory, { recursive: true }).then(() => writeFile(new URL(name, directory), body));
}

function cookies(result: request.Response) {
  return result.headers['set-cookie'] as unknown as string[];
}

async function login(realm: 'admin' | 'customer', email: string) {
  const result = await pair('post', '/api/' + realm + '/auth/login', 200, { body: { email, password: f.password } });
  return result.map((entry) => entry.body.data.accessToken) as [string, string];
}

beforeAll(async () => {
  f = await createCampaign5Fixture();
  mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' }, binary: { version: '7.0.24' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([...Object.values(models), OperationGuard, ProductImageAsset, StockMovement].map((model) => model.init()));
  const other = await f.member();
  await models.Admin.create({ _id: f.staff.publicId, email: f.staff.email, name: 'Fixture Person', passwordHash: f.hash, role: 'admin' });
  for (const owner of [f.owner, other])
    await models.Customer.create({ _id: owner.publicId, email: owner.email, name: 'Fixture Person', passwordHash: f.hash });
  for (const slug of ['contract-campaign', 'other-contract']) {
    const settings = { slug, title: 'Synthetic campaign', sponsor: 'Fixture sponsor', organizer: 'Fixture organizer',
      venue: 'Fixture clinic', venueMapQuery: 'Dhaka', dates: [date], dailyStartTime: '09:00', slotDurationMinutes: 20,
      maxSlotsPerDay: 7, registrationOpensAt: new Date('2020-01-01T00:00:00Z'),
      registrationClosesAt: new Date('2090-12-31T00:00:00Z') };
    await models.Campaign.create(settings);
    await f.campaign(slug, settings);
  }
  apps = [createApp(), postgresContractApp(f, {
    name: 'cloudinary-synthetic', stageUpload: stage, confirmDraft: async (token) => token === 'fixture-proof'
      ? { ...draft, provider: 'cloudinary-synthetic', contentType: 'image/png', bytes: 9 } : undefined,
    remove, presence: async () => 'absent',
  }, { merchant: '01700000000' })];
  pair = contractPair(apps);
  [staff, member, another] = await Promise.all([login('admin', f.staff.email), login('customer', f.owner.email), login('customer', other.email)]);
});

afterAll(async () => {
  try {
    await mongoose.disconnect();
    await mongo?.stop();
  } finally {
    await f?.cleanup();
  }
});

it('mounts equal method and path sets and applies each advertised authorization boundary', async () => {
  expect(mountedRoutes(apps[1])).toEqual(mountedRoutes(apps[0]));
  const [mongoHealth, sqlHealth] = await pair('get', '/api/health', 200);
  expect(mongoHealth.body).toEqual(sqlHealth.body);
  for (const [method, route] of [['get', shop + '/customers'], ['get', shop + '/orders'], ['post', orders],
    ['get', cart], ['get', campaign + '/appointments/export'], ['post', shop + '/products/upload-image']] as const) {
    const [left, right] = await pair(method, route, 401);
    for (const response of [left,right]) expect(response.body).toMatchObject({ success: false, errorCode: 'UNAUTHORIZED' });
  }
  await pair('get', shop + '/settings', 401, { tokens: member });
  await pair('get', cart, 401, { tokens: staff });
  await pair('get', '/api/admin/auth/me', 200, { tokens: staff });
  await pair('get', '/api/customer/auth/me', 200, { tokens: member });
});

it('compares realm-specific registration, profile, session cookies, rotation and late logout', async () => {
  const email = 'contract-session@example.test';
  const registered = await pair('post', '/api/customer/auth/register', 201,
    { body: { name: 'Synthetic registration', email, password: f.password } });
  const signedIn = await pair('post', '/api/admin/auth/login', 200, { body: { email: f.staff.email, password: f.password } });
  for (const [realm, name, responses] of [
    ['customer', 'customerRefreshToken', registered], ['admin', 'refreshToken', signedIn],
  ] as const) {
    const base = '/api/' + realm + '/auth';
    const expectedId = responses.map(({ body }) => body.data.sessionId);
    for (const [index, app] of apps.entries()) {
      const cookie = cookies(responses[index])[0];
      expect(cookie).toMatch(new RegExp('^' + name + '='));
      expect(cookie).toContain('Path=' + base);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Max-Age=604800');
      expect(cookie).not.toContain('; Secure');
      expect(responses[index].body.data).not.toHaveProperty('refreshToken');
      const rotated = await request(app).post(base + '/refresh').set('Cookie', cookie.split(';')[0])
        .send({ sessionId: expectedId[index] }).expect(200);
      expect(rotated.body.data.sessionId).toBe(expectedId[index]);
      const activeCookie = cookies(rotated)[0].split(';')[0];
      const invalidRetry = await request(app).post(base + '/logout').set('Cookie', activeCookie)
        .send({ sessionId: makePublicId(), preserveCookie: true }).expect(200);
      expect(invalidRetry.headers['set-cookie']).toBeUndefined();
      await request(app).get(base + '/me')
        .set('Authorization', 'Bearer ' + rotated.body.data.accessToken).expect(200);
      const logout = await request(app).post(base + '/logout').set('Cookie', cookies(rotated)[0].split(';')[0])
        .send({ sessionId: expectedId[index] }).expect(200);
      expect(cookies(logout)[0]).toContain('Path=' + base);
      await request(app).post(base + '/refresh').set('Cookie', cookies(rotated)[0].split(';')[0]).expect(401);
    }
  }
  const responses = await pair('patch', '/api/customer/auth/profile', 200,
    { tokens: member, body: { name: 'Synthetic profile', phone: '01700000000' } });
  for (const entry of responses) expect(entry.body.data.customer).toMatchObject({ id: f.owner.publicId, name: 'Synthetic profile' });
});

it('compares catalogue and directory payloads, price/stock results, archive behavior and settings', async () => {
  const cats = await pair('post', shop + '/categories', 201, { tokens: staff, body: { name: 'Fixture Food' } });
  const categoryRoutes = cats.map(({ body }) => shop + '/categories/' + body.data._id) as [string, string];
  await pair('patch', categoryRoutes, 200, { tokens: staff, body: { name: 'Fixture Food Updated' } });
  for (const route of [shop + '/categories', publicShop + '/categories']) {
    const pages = await pair('get', route, 200, { tokens: staff });
    for (const page of pages) expect(page.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Fixture Food Updated' })]));
  }
  const products = await pair('post', shop + '/products', 201, { tokens: staff, body: cats.map(({ body }) => ({
    name: 'Synthetic catalogue item', categoryId: body.data._id, priceRegular: 97, priceDiscounted: 80, stock: 4,
  })) as [object, object] });
  const routes = products.map(({ body }) => shop + '/products/' + body.data._id) as [string,string];
  const filters = new URLSearchParams({ search: 'Synthetic', categorySlug: cats[0].body.data.slug, inStockOnly: 'true',
    minPrice: '79', maxPrice: '81' });
  for (const route of [publicShop + '/products?' + filters, shop + '/products?search=Synthetic']) {
    const pages = await pair('get', route, 200, { tokens: staff });
    for (const page of pages) expect(page.body.data).toMatchObject({ total: 1, data: [expect.objectContaining({ priceDiscounted: 80, stock: 4 })] });
  }
  await pair('get', publicShop + '/products/' + products[0].body.data.slug, 200);
  const [adminProduct, sqlProduct] = await pair('get', routes, 200, { tokens: staff });
  expect(sqlProduct.body.data.stock).toBe(adminProduct.body.data.stock);
  await pair('patch', routes, 200, { tokens: staff, body: { description: 'Synthetic metadata change' } });
  await pair('delete', routes, 200, { tokens: staff });
  await pair('get', publicShop + '/products/' + products[0].body.data.slug, 404);
  await pair('delete', categoryRoutes, 200, { tokens: staff });

  const directory = await pair('get', shop + '/customers?search=' + encodeURIComponent(f.owner.email), 200, { tokens: staff });
  for (const entry of directory) expect(entry.body.data).toMatchObject({ total: 1, data: [expect.objectContaining({ id: f.owner.publicId })] });
  const details = await pair('get', shop + '/customers/' + f.owner.publicId, 200, { tokens: staff });
  for (const entry of details) expect(entry.body.data.customer).toMatchObject({ id: f.owner.publicId, email: f.owner.email });
  await pair('get', shop + '/settings', 200, { tokens: staff });
  await pair('patch', shop + '/settings', 400, { tokens: staff, body: { deliveryChargeBdt: -1 } });
  await pair('patch', shop + '/settings', 200, { tokens: staff, body: { deliveryChargeBdt: 60 } });
  const [left, right] = await pair('get', publicShop + '/payment-info', 200);
  expect(left.body).toEqual(right.body);
});

it('compares owned cart, no-quote checkout, quote invalidation, idempotency, payments, and PDF downloads', async () => {
  const label = 'বাংলা পোষা প্রাণীর খাবার / Pet food';
  const product = await pair('post', shop + '/products', 201, { tokens: staff,
    body: { name: label, priceRegular: 100, priceDiscounted: 90, stock: 10 } });
  const lines = product.map(({ body }) => ({ productId: body.data._id, quantity: 1 })) as [{ productId: string; quantity: number }, { productId: string; quantity: number }];
  const added = await pair('post', cart + '/items', 200, { tokens: member, body: lines });
  await pair('patch', cart + '/items', 200, { tokens: member, body: lines.map((line) => ({ ...line, quantity: 2 })) as [object, object] });
  await pair('delete', cart + '/items', 200, { tokens: member, body: lines });
  await pair('post', cart + '/items', 200, { tokens: member, body: lines });
  for (const result of added) expect(result.body.data.items[0]).toMatchObject({ quantity: 1 });
  const originalCarts = await pair('get', cart, 200, { tokens: member });
  await pair('patch', shop + '/settings', 200, { tokens: staff, body: { deliveryChargeBdt: 70 } });
  const stale = await pair('post', orders, 409, { tokens: member, body: originalCarts.map(({ body }) => submission(randomUUID(), body.data.quote)) as [object, object] });
  for (const result of stale) expect(result.body.errorCode).toBe('CHECKOUT_QUOTE_CHANGED');
  const paidInput = submission();
  const placed = await pair('post', orders, 201, { tokens: member, body: paidInput });
  for (const response of placed) expect(response.body.data).toMatchObject({ subtotal: 90, deliveryCharge: 70, total: 160, orderStatus: 'Pending', paymentStatus: 'Pending Verification' });
  const refs = placed.map(({ body }) => body.data._id) as [string, string];
  const my = refs.map((id) => orders + '/' + id) as [string, string];
  const admin = refs.map((id) => shop + '/orders/' + id) as [string, string];
  const suffix = (paths: [string, string], tail: string): [string, string] => [paths[0] + tail, paths[1] + tail];
  const repeated = await pair('post', orders, 201, { tokens: member, body: paidInput });
  expect(repeated.map(({ body }) => body.data._id)).toEqual(refs);
  expect((await models.Product.findById(lines[0].productId))?.stock).toBe(9);
  expect((await f.catalogue.detailAdmin(f.staff, lines[1].productId)).stock).toBe(9);
  await pair('post', orders + '/checkout/recover', 200, { tokens: member, body: { checkoutKey: paidInput.checkoutKey } });
  await pair('post', orders + '/checkout/recover', 404, { tokens: member, body: {} });
  await pair('post', orders + '/checkout/recover', 404, { tokens: another, body: { checkoutKey: paidInput.checkoutKey } });
  const cleared = await pair('get', cart, 200, { tokens: member });
  for (const result of cleared) expect(result.body.data).toMatchObject({ items: [], hasPendingCheckout: false });
  const summaries = await pair('get', orders + '/summary', 200, { tokens: member });
  expect(summaries[1].body.data).toEqual(summaries[0].body.data);
  await pair('get', orders, 200, { tokens: member });
  await pair('get', shop + '/orders', 200, { tokens: staff });
  await pair('get', my, 200, { tokens: member });
  await pair('get', my, 404, { tokens: another });
  await pair('get', admin, 200, { tokens: staff });
  await pair('get', orders + '/malformed', 404, { tokens: member });
  await pair('get', shop + '/orders/' + makePublicId(), 404, { tokens: staff });
  await pair('post', shop + '/orders/' + makePublicId() + '/recover-checkout', 404, { tokens: staff });
  await pair('get', suffix(my, '/invoice.pdf'), 403, { tokens: member });
  await pair('get', suffix(admin, '/invoice.pdf'), 403, { tokens: staff });
  await pair('patch', suffix(admin, '/status'), 400, { tokens: staff, body: { orderStatus: 'Processing' } });
  await pair('patch', suffix(admin, '/verify-payment'), 200, { tokens: staff });
  await pair('patch', suffix(admin, '/verify-payment'), 409, { tokens: staff });
  await pair('patch', suffix(admin, '/status'), 200, { tokens: staff, body: { orderStatus: 'Cancelled' } });
  await pair('get', suffix(my, '/invoice.pdf'), 404, { tokens: another });
  const invoices = await pair('get', suffix(my, '/invoice.pdf'), 200, { tokens: member });
  await pair('get', suffix(admin, '/invoice.pdf'), 200, { tokens: staff });
  for (const response of invoices) {
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="invoice-PP-/);
    expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
  }
  expect(invoices[1].headers['cache-control']).toBe('private, no-store');
  await samples('synthetic-shop-invoice-postgresql.pdf', invoices[1].body);
  await samples('synthetic-shop-invoice-mongodb.pdf', invoices[0].body);

  for (const reason of ['cancel', 'reject']) {
    await pair('post', cart + '/items', 200, { tokens: member, body: lines });
    const order = await pair('post', orders, 201, { tokens: member, body: submission() });
    const ids = order.map(({ body }) => body.data._id) as [string, string];
    const path = (id: string) => reason === 'cancel' ? orders + '/' + id + '/cancel' : shop + '/orders/' + id + '/reject-payment';
    const cancelled = await pair('patch', ids.map(path) as [string, string], 200,
      reason === 'cancel' ? { tokens: member } : { tokens: staff, body: { reason: 'Synthetic rejection' } });
    for (const response of cancelled) expect(response.body.data.orderStatus).toBe('Cancelled');
    if (reason === 'reject') await pair('get', suffix(ids.map((id) => orders + '/' + id) as [string, string], '/invoice.pdf'), 403, { tokens: member });
  }
  const dashboards = await pair('get', shop + '/dashboard/stats', 200, { tokens: staff });
  expect(dashboards.map(({ body }) => body.data.totalOrders)).toEqual([3, 3]);
  expect((await models.Product.findById(lines[0].productId))?.stock).toBe(10);
  expect((await f.catalogue.detailAdmin(f.staff, lines[1].productId)).stock).toBe(10);
});

it('exposes owned held checkout through safe indicators and never credits or publishes a held attempt', async () => {
  const held = await f.member();
  const log = await request(apps[1]).post('/api/customer/auth/login').send({ email: held.email, password: f.password }).expect(200);
  const token = 'Bearer ' + log.body.data.accessToken;
  const product = await f.catalogue.createProduct(f.staff, { name: 'Held fixture', priceRegular: 20, priceDiscounted: 20, stock: 7 });
  const id = makePublicId();
  const input = submission();
  const row = { _id: id, ...input, customerId: held.publicId, checkoutState: 'Reserving', paymentMethod: 'bKash',
    paymentStatus: 'Pending Verification', orderStatus: 'Pending', orderNumber: 'PP-20000220-' + id.slice(-10).toUpperCase(),
    subtotal: 20, deliveryCharge: 70, total: 90, isActive: true,
    items: [{ productId: product._id, name: 'Held fixture', quantity: 1, unitPriceRegular: 20, unitPriceDiscounted: 20, lineTotal: 20 }] };
  const imported = await importSalesFixture(f.repo, { orders: [row] });
  expect(imported.results[0]).toMatchObject({ state: 'held', notes: expect.arrayContaining(['unpublished_checkout']) });
  const tables = defineSalesTables(f.t, f.identity.tables.accounts);
  const snapshot = async () => Promise.all([tables.attempts, tables.orders, tables.movements, tables.history, tables.intents].map((t) => f.db.$count(t)));
  const before = await snapshot();
  const result = await request(apps[1]).get(cart).set('Authorization', token).expect(200);
  expect(result.body.data.hasPendingCheckout).toBe(true);
  const other = await request(apps[1]).get(cart).set('Authorization', 'Bearer ' + another[1]).expect(200);
  expect(other.body.data.hasPendingCheckout).toBe(false);
  for (const body of [{}, { checkoutKey: input.checkoutKey }]) {
    const response = await request(apps[1]).post(orders + '/checkout/recover').set('Authorization', token).send(body).expect(409);
    expect(response.body.errorCode).toBe('CHECKOUT_IN_PROGRESS');
    expect(response.text).not.toContain(row.paymentReference);
  }
  const listing = await request(apps[1]).get(shop + '/orders').query({ inventory: 'Checkout recovery', search: id })
    .set('Authorization', 'Bearer ' + staff[1]).expect(200);
  expect(listing.body.data.data).toEqual([{ _id: id, createdAt: null, kind: 'checkout-reconciliation',
    checkoutState: 'Held', requiresReview: true }]);
  for (const privateField of [held.publicId, row.paymentReference, row.shippingAddress, row.checkoutKey])
    expect(listing.text).not.toContain(privateField);
  const attempted = await request(apps[1]).post(shop + '/orders/' + id + '/recover-checkout')
    .set('Authorization', 'Bearer ' + staff[1]).expect(409);
  expect(attempted.body.errorCode).toBe('CHECKOUT_IN_PROGRESS');
  const history = await request(apps[1]).get(orders).set('Authorization', token).expect(200);
  expect(history.body.data.total).toBe(0);
  expect(await snapshot()).toEqual(before);
  expect((await f.catalogue.detailAdmin(f.staff, product._id)).stock).toBe(7);
});

it('renders a historical paid cancellation from its immutable snapshot when optional metadata is missing', async () => {
  const owner = await f.member();
  const id = makePublicId();
  const product = await f.catalogue.createProduct(f.staff, { name: 'Current name', priceRegular: 150, priceDiscounted: 120, stock: 7 });
  const orderNumber = 'PP-20000220-' + id.slice(-10).toUpperCase();
  const historical = { ...submission(), _id: id, customerId: owner.publicId, paymentMethod: 'bKash',
    paymentStatus: 'Verified', orderStatus: 'Cancelled', orderNumber, paymentAmount: 205, isActive: false,
    subtotal: 145, deliveryCharge: 60, total: 205, shippingName: 'Fixture Recipient',
    shippingAddress: 'Synthetic historical address', verifiedAt: null, createdAt: null, updatedAt: null,
    items: [{ productId: product._id, name: 'বাংলা পুরনো পণ্য / Historical product', variantLabel: 'Old label',
      quantity: 2, unitPriceRegular: 85, unitPriceDiscounted: 72.5, lineTotal: 145 }] };
  expect((await importSalesFixture(f.repo, { orders: [historical] })).results[0].state).toBe('imported');
  const bearer = 'Bearer ' + staff[1];
  const original = await request(apps[1]).get(shop + '/orders/' + id).set('Authorization', bearer).expect(200);
  expect(original.body.data).toMatchObject({ orderNumber, createdAt: null, total: 205, deliveryCharge: 60,
    paymentStatus: 'Verified', orderStatus: 'Cancelled', items: [expect.objectContaining({ name: historical.items[0].name,
      variantLabel: 'Old label', quantity: 2, unitPriceRegular: 85, unitPriceDiscounted: 72.5 })] });
  const invoice = await request(apps[1]).get(shop + '/orders/' + id + '/invoice.pdf').set('Authorization', bearer).expect(200);
  expect(invoice.headers['content-disposition']).toBe('attachment; filename="invoice-' + orderNumber + '.pdf"');
  expect(invoice.body.subarray(0, 5).toString()).toBe('%PDF-');
  await samples('synthetic-historical-shop-invoice-postgresql.pdf', invoice.body);
});

it('compares multipart validation, public draft response and cleanup, and protects revision-aware image edits', async () => {
  mock.upload.mockResolvedValue(draft);
  mock.remove.mockResolvedValue(true);
  const uploadPath = shop + '/products/upload-image';
  for (const app of apps) {
    const index = apps.indexOf(app);
    await request(app).post(uploadPath).set('Authorization', 'Bearer ' + staff[index]).expect(400);
    const response = await request(app).post(uploadPath).set('Authorization', 'Bearer ' + staff[index])
      .attach('image', Buffer.from('synthetic'), { filename: 'fixture.png', contentType: 'image/png' }).expect(201);
    expect(response.body.data).toEqual(draft);
  }
  expect(stage).toHaveBeenCalledTimes(1);
  const bearer = 'Bearer ' + staff[1];
  const p = await request(apps[1]).post(shop + '/products').set('Authorization', bearer)
    .send({ name: 'Concurrent fixture image', stock: 3, priceRegular: 15, priceDiscounted: 15 }).expect(201);
  const endpoint = shop + '/products/' + p.body.data._id;
  const catalogRevision = p.body.data.catalogRevision;
  const images = ['https://img.example.test/fixed-legacy.png'];
  await request(apps[1]).patch(endpoint).set('Authorization', bearer).send({ images }).expect(409);
  await request(apps[1]).patch(endpoint).set('Authorization', bearer).send({ images, catalogRevision }).expect(200);
  await request(apps[1]).patch(endpoint).set('Authorization', bearer).send({ description: 'Metadata only' }).expect(200);
  await request(apps[1]).patch(endpoint).set('Authorization', bearer).send({ images: [], catalogRevision }).expect(409);
  const actual = await request(apps[1]).get(endpoint).set('Authorization', bearer).expect(200);
  expect(actual.body.data).toMatchObject({ images, description: 'Metadata only' });

  remove.mockResolvedValueOnce('failed');
  await request(apps[1]).delete(uploadPath).query({ publicId: proofKey }).set('Authorization', bearer).expect(502);
  await pair('delete', uploadPath + '?publicId=' + encodeURIComponent(proofKey), 200, { tokens: staff });
  expect(remove).toHaveBeenCalledTimes(2);
});

it('compares campaign configuration, scheduling, scoped writes and file transport', async () => {
  await pair('get', '/api/admin/campaigns', 200, { tokens: staff });
  const detail = await pair('get', publicCampaign, 200);
  for (const entry of detail) expect(entry.body.data).toMatchObject({ dates: [date], maxSlotsPerDay: 7 });
  const config = await pair('patch', campaign + '/config', 200, { tokens: staff,
    body: { maxSlotsPerDay: 6, dates: ['2042-06-15'], title: 'Outside HTTP allowlist' } });
  for (const entry of config) expect(entry.body.data).toMatchObject({ maxSlotsPerDay: 6, dates: [date], title: 'Synthetic campaign' });
  await pair('get', publicCampaign + '/slots?date=' + date, 200);
  await pair('get', campaign + '/slots?date=' + date, 200, { tokens: staff });
  for (const operation of ['block','unblock']) {
    await pair('patch', campaign + '/slots/' + operation, 200, { tokens: staff, body: { date, slotNumber: 6 } });
  }
  await pair('patch', campaign + '/day-status', 200, { tokens: staff, body: { date, status: 'closed' } });
  await pair('patch', campaign + '/day-status', 200, { tokens: staff, body: { date, status: 'open' } });
  const appointmentInput = inputFor('বাংলা পোষা প্রাণী / Pet', 1, date);
  const created = await pair('post', publicCampaign + '/appointments', 201, { body: appointmentInput });
  const ids = created.map(({ body }) => body.data.id) as [string, string];
  const route = (path: string, tail = ''): [string, string] => ids.map((id) => path + '/appointments/' + id + tail) as [string, string];
  await pair('get', route(campaign), 200, { tokens: staff });
  await pair('get', route('/api/admin/campaigns/other-contract'), 404, { tokens: staff });
  await pair('patch', route(campaign, '/notes'), 200, { tokens: staff, body: { notes: 'Synthetic follow-up' } });
  await pair('get', route(campaign, '/ticket.pdf'), 403, { tokens: staff });
  await pair('get', route('/api/admin/campaigns/other-contract', '/ticket.pdf'), 404, { tokens: staff });
  await pair('patch', route(campaign, '/status'), 400, { tokens: staff, body: { status: 'Confirmed' } });
  await pair('patch', route(campaign, '/verify-payment'), 200, { tokens: staff });
  const tickets = await pair('get', route(campaign, '/ticket.pdf'), 200, { tokens: staff });
  for (const ticket of tickets) {
    expect(ticket.headers['content-type']).toBe('application/pdf');
    expect(ticket.headers['content-disposition']).toMatch(/attachment; filename="ticket-/);
    expect(ticket.body.subarray(0,5).toString()).toBe('%PDF-');
  }
  await samples('synthetic-campaign-ticket-postgresql.pdf', tickets[1].body);
  const walk = await pair('post', campaign + '/appointments', 201, { tokens: staff, body: inputFor('Synthetic walk-in', 2, date) });
  const walkPaths = walk.map(({ body }) => campaign + '/appointments/' + body.data._id) as [string, string];
  await pair('patch', walkPaths.map((path) => path + '/reject-payment') as [string, string], 200, { tokens: staff, body: { reason: 'Synthetic rejection' } });
  await pair('delete', walkPaths, 200, { tokens: staff });
  await pair('get', campaign + '/appointments', 200, { tokens: staff });
  await pair('get', campaign + '/dashboard/stats', 200, { tokens: staff });
  const csv = await pair('get', campaign + '/appointments/export?format=csv&status=Confirmed', 200, { tokens: staff });
  for (const response of csv) {
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toMatch(/attachment; filename="appointments-contract-campaign-.+\.csv"/);
    expect(response.text).toContain('বাংলা পোষা প্রাণী');
    expect(response.text).not.toContain('Synthetic walk-in');
  }
  const empty = await pair('get', campaign + '/appointments/export?format=csv&search=MissingFixture', 200, { tokens: staff });
  for (const response of empty) {
    expect(response.text.trim().split(/\r?\n/)).toHaveLength(1);
    expect(response.text).toContain('Guardian Name');
  }
  await samples('synthetic-campaign-export.csv', Buffer.from(csv[1].text));
  const excel = await pair('get', campaign + '/appointments/export?format=xlsx&status=Confirmed', 200, { tokens: staff });
  for (const response of excel) expect(response.headers['content-type']).toContain('spreadsheetml.sheet');
  const sqlExcel = await request(apps[1]).get(campaign + '/appointments/export')
    .query({ format: 'xlsx', status: 'Confirmed' }).set('Authorization', 'Bearer ' + staff[1]).buffer(true)
    .parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => done(null, Buffer.concat(chunks)));
      stream.on('error', done);
    }).expect(200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(sqlExcel.body);
  expect(workbook.getWorksheet('Appointments')?.getCell('E2').value).toBe('বাংলা পোষা প্রাণী / Pet');
});

it('replays campaign request keys by operation and rejects conflicting content without a second write', async () => {
  const key = nonce();
  const input = inputFor('Synthetic replay', 3, date);
  const call = (body: object, token: string = key) => request(apps[1]).post(publicCampaign + '/appointments').set('Idempotency-Key', token).send(body);
  const placed = await call(input).expect(201);
  const before = await f.count();
  expect((await call(input).expect(201)).body).toEqual(placed.body);
  await call({ ...input, petName: 'Altered input' }).expect(409);
  await call(input, '!').expect(400);
  expect(await f.count()).toEqual(before);
  expect(placed.body.data).not.toHaveProperty('paymentReference');

  const separated = await request(apps[1]).post('/api/public/campaigns/other-contract/appointments')
    .set('Idempotency-Key', key).send(inputFor('Same key in another campaign', 3, date)).expect(201);
  expect(separated.body.data.id).not.toBe(placed.body.data.id);
  const walkIn = (body: object) => request(apps[1]).post(campaign + '/appointments')
    .set('Authorization', 'Bearer ' + staff[1]).set('Idempotency-Key', key).send(body);
  const staffInput = inputFor('Same key in staff channel', 4, date);
  const staffBooking = await walkIn(staffInput).expect(201);
  expect(staffBooking.body.data._id).not.toBe(placed.body.data.id);
  expect((await walkIn(staffInput).expect(201)).body).toEqual(staffBooking.body);
  expect((await f.count()).requests).toBe(before.requests + 2);
});

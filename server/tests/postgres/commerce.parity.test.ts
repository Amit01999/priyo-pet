import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { asyncHandler } from '../../src/middlewares/asyncHandler.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { Unauthorized } from '../../src/errors/httpErrors.js';
import { requireAuth } from '../../src/middlewares/requireAuth.js';
import { requireCustomerAuth } from '../../src/middlewares/requireCustomerAuth.js';
import shopRouter from '../../src/routes/public/shop.routes.js';
import cartRouter from '../../src/routes/customer/cart.routes.js';
import * as customerAuthController from '../../src/controllers/customerAuth.controller.js';
import * as directoryController from '../../src/controllers/adminCustomer.controller.js';
import * as settingsController from '../../src/controllers/adminShopSettings.controller.js';
import * as productsController from '../../src/controllers/adminProduct.controller.js';
import { Admin } from '../../src/models/Admin.model.js';
import { Customer } from '../../src/models/Customer.model.js';
import { Category } from '../../src/models/Category.model.js';
import { Product } from '../../src/models/Product.model.js';
import { Cart } from '../../src/models/Cart.model.js';
import { ShopSettings } from '../../src/models/ShopSettings.model.js';
import { RefreshToken } from '../../src/models/RefreshToken.model.js';
import { CustomerRefreshToken } from '../../src/models/CustomerRefreshToken.model.js';
import * as mongoStaff from '../../src/services/auth.service.js';
import * as mongoCustomer from '../../src/services/customerAuth.service.js';
import {
  adminListProductsQuerySchema,
  listProductsQuerySchema,
} from '../../src/validators/shopCatalog.validators.js';
import {
  addCartItemSchema,
  removeCartItemSchema,
  updateCartItemSchema,
} from '../../src/validators/cart.validators.js';
import { importCommerceFixture } from '../../src/db/postgres/commerce/legacy.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { createCommerceFixture, type CommerceFixture } from './commerceFixture.js';
import { requireSession } from './identityFixture.js';
import type { CommerceSession } from '../../src/db/postgres/commerce/repository.js';
import { z } from 'zod';

vi.mock('../../src/config/env.js', async () => {
  const { randomBytes } = await import('node:crypto');
  return {
    isTest: true,
    isProduction: false,
    env: {
      JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
      JWT_ACCESS_EXPIRES_IN: '15m',
      REFRESH_TOKEN_EXPIRES_IN_DAYS: 7,
    },
  };
});

let f: CommerceFixture;
let mongo: MongoMemoryServer | undefined;
let legacy: express.Express;
let pg: express.Express;
let credentials: { legacyStaff: string; legacyCustomer: string; pgStaff: string; pgCustomer: string };
const categoryId = makePublicId();
const hiddenCategory = makePublicId();
const archivedCategory = makePublicId();
const productId = makePublicId();
const variantId = makePublicId();
const fixedTime = new Date('2024-08-16T03:00:00Z');
const timestamps = { createdAt: fixedTime, updatedAt: fixedTime };
const input = { productId, variantId, quantity: 2 };

function mountSql(fixture: CommerceFixture) {
  // The adapter is imported only by this test. Production keeps the real MongoDB router.
  const app = express().use(express.json());
  async function actor(req: express.Request, realm: CommerceSession['realm']): Promise<CommerceSession> {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw Unauthorized('Missing access token');
    const user = await fixture.identity.auth.authenticate(realm, token);
    const row = await fixture.identity.repository.read.findAccount({ realm, publicId: user.id });
    if (!row) throw Unauthorized();
    return { accountId: row.id, realm };
  }
  const ok = (res: express.Response, data: unknown, message?: string) =>
    res.json({ success: true, ...(message ? { message } : {}), data });
  app.get(
    '/public/products',
    asyncHandler(async (req, res) =>
      ok(res, await fixture.catalogue.list(listProductsQuerySchema.parse(req.query))),
    ),
  );
  app.get(
    '/public/products/:slug',
    asyncHandler(async (req, res) => ok(res, await fixture.catalogue.detail(req.params.slug))),
  );
  app.get(
    '/public/categories',
    asyncHandler(async (_req, res) => ok(res, await fixture.catalogue.categories())),
  );
  app.get(
    '/profile',
    asyncHandler(async (req, res) =>
      ok(res, { customer: await fixture.customer.getProfile(await actor(req, 'customer')) }),
    ),
  );
  app.patch(
    '/profile',
    asyncHandler(async (req, res) =>
      ok(
        res,
        { customer: await fixture.customer.updateProfile(await actor(req, 'customer'), req.body) },
        'Profile updated',
      ),
    ),
  );
  app.get(
    '/admin/customers',
    asyncHandler(async (req, res) =>
      ok(
        res,
        await fixture.customer.list(
          await actor(req, 'staff'),
          z
            .object({
              page: z.coerce.number().int().min(1).default(1),
              limit: z.coerce.number().int().min(1).max(100).default(20),
              search: z.string().trim().max(200).optional(),
            })
            .parse(req.query),
        ),
      ),
    ),
  );
  app.get(
    '/admin/products',
    asyncHandler(async (req, res) =>
      ok(
        res,
        await fixture.catalogue.listAdmin(
          await actor(req, 'staff'),
          adminListProductsQuerySchema.parse(req.query),
        ),
      ),
    ),
  );
  app.get(
    '/settings',
    asyncHandler(async (req, res) => {
      await actor(req, 'staff');
      ok(res, await fixture.settings.read());
    }),
  );
  app.patch(
    '/settings',
    asyncHandler(async (req, res) =>
      ok(
        res,
        await fixture.settings.update(await actor(req, 'staff'), req.body.deliveryChargeBdt),
        'Settings updated',
      ),
    ),
  );
  app.get(
    '/cart',
    asyncHandler(async (req, res) =>
      ok(res, { ...(await fixture.cart.get(await actor(req, 'customer'))).view, hasPendingCheckout: false }),
    ),
  );
  app.post(
    '/cart/items',
    asyncHandler(async (req, res) =>
      ok(
        res,
        (await fixture.cart.add(await actor(req, 'customer'), addCartItemSchema.parse(req.body))).view,
        'Added to cart',
      ),
    ),
  );
  app.patch(
    '/cart/items',
    asyncHandler(async (req, res) =>
      ok(
        res,
        (await fixture.cart.setQuantity(await actor(req, 'customer'), updateCartItemSchema.parse(req.body)))
          .view,
        'Cart updated',
      ),
    ),
  );
  app.delete(
    '/cart/items',
    asyncHandler(async (req, res) =>
      ok(
        res,
        (await fixture.cart.remove(await actor(req, 'customer'), removeCartItemSchema.parse(req.body))).view,
        'Item removed',
      ),
    ),
  );
  return app.use(errorHandler);
}

beforeAll(async () => {
  f = await createCommerceFixture();
  mongo = await MongoMemoryServer.create({
    instance: { storageEngine: 'wiredTiger' },
    binary: { version: '7.0.24' },
  });
  await mongoose.connect(mongo.getUri());
  await Promise.all([
    Admin.init(),
    Customer.init(),
    Category.init(),
    Product.init(),
    Cart.init(),
    ShopSettings.init(),
    RefreshToken.init(),
    CustomerRefreshToken.init(),
  ]);
  const customer = await f.identity.repository.read.findAccount({
    realm: 'customer',
    publicId: f.owner.publicId,
  });
  await Customer.create({
    _id: f.owner.publicId,
    name: 'Fixture Person',
    email: f.owner.email,
    passwordHash: f.hash,
    createdAt: customer?.createdAt,
    updatedAt: customer?.updatedAt,
  });
  await Admin.create({
    _id: f.staff.publicId,
    name: 'Fixture Person',
    email: f.staff.email,
    passwordHash: f.hash,
    role: 'admin',
  });
  const fixture = {
    categories: [
      { _id: categoryId, name: 'Visible test', slug: 'visible-test', ...timestamps },
      { _id: hiddenCategory, name: 'Hidden test', slug: 'hidden-test', isActive: false, ...timestamps },
      {
        _id: archivedCategory,
        name: 'Old test',
        slug: '~archived~' + archivedCategory,
        archivedAt: fixedTime,
        isActive: false,
        ...timestamps,
      },
    ],
    products: [
      {
        _id: productId,
        name: 'নীল [Pet] Sample',
        slug: 'variant-parity',
        categoryId,
        inventoryRevision: 1,
        images: ['https://images.example.test/sample.png'],
        hasVariants: true,
        ...timestamps,
        variants: [
          { _id: makePublicId(), label: 'Cheap', priceRegular: 5, priceDiscounted: 4, stock: 0 },
          { _id: variantId, label: 'Available size', priceRegular: 20, priceDiscounted: 14.5, stock: 10 },
          {
            _id: makePublicId(),
            label: 'Disabled size',
            priceRegular: 7,
            priceDiscounted: 6,
            stock: 9,
            isEnabled: false,
          },
        ],
      },
      ...[hiddenCategory, archivedCategory].map((categoryId, n) => ({
        _id: makePublicId(),
        name: 'Hidden parent ' + n,
        slug: 'hidden-parent-' + n,
        categoryId,
        hasVariants: false,
        priceRegular: 10,
        priceDiscounted: 10,
        stock: 4,
        ...timestamps,
      })),
    ],
    settings: [{ _id: makePublicId(), deliveryChargeBdt: 65.5, ...timestamps }],
  };
  expect(
    (await importCommerceFixture(f.repo, f.identity.repository, fixture)).every(
      (row) => row.status === 'imported',
    ),
  ).toBe(true);
  await Category.create(fixture.categories);
  await Product.create(fixture.products);
  await ShopSettings.create(fixture.settings);
  const [legacyStaff, legacyCustomer, pgStaff, pgCustomer] = await Promise.all([
    mongoStaff.login(f.staff.email, f.password),
    mongoCustomer.login(f.owner.email, f.password),
    f.identity.auth.login('staff', f.staff.email, f.password),
    f.identity.auth.login('customer', f.owner.email, f.password),
  ]);
  credentials = {
    legacyStaff: legacyStaff.accessToken,
    legacyCustomer: legacyCustomer.accessToken,
    pgStaff: requireSession(pgStaff).accessToken,
    pgCustomer: requireSession(pgCustomer).accessToken,
  };
  legacy = express().use(express.json()).use('/public', shopRouter).use('/cart', cartRouter);
  legacy.get('/profile', requireCustomerAuth, customerAuthController.me);
  legacy.patch('/profile', requireCustomerAuth, customerAuthController.updateProfile);
  legacy.get('/admin/customers', requireAuth, directoryController.list);
  legacy.get('/admin/products', requireAuth, productsController.list);
  legacy.get('/settings', requireAuth, settingsController.getSettings);
  legacy.patch('/settings', requireAuth, settingsController.updateSettings);
  legacy.use(errorHandler);
  pg = mountSql(f);
}, 60_000);

afterAll(async () => {
  try {
    await mongoose.disconnect();
    await mongo?.stop();
  } finally {
    await f?.dispose();
  }
});

function both(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  realm?: 'staff' | 'customer',
  payload?: Record<string, unknown>,
) {
  return Promise.all(
    [legacy, pg].map((app, position) => {
      const req = request(app)[method](path);
      if (realm)
        req.set(
          'Authorization',
          'Bearer ' +
            (realm === 'staff'
              ? position
                ? credentials.pgStaff
                : credentials.legacyStaff
              : position
                ? credentials.pgCustomer
                : credentials.legacyCustomer),
        );
      return payload ? req.send(payload) : req;
    }),
  );
}

it('compares profile updates and protected staff directory summaries without order fixtures', async () => {
  const patch = await both('patch', '/profile', 'customer', { phone: '+8801712345678', district: 'Dhaka' });
  expect(patch.map((r) => r.status)).toEqual([200, 200]);
  expect(patch[1].body).toEqual(patch[0].body);
  const me = await both('get', '/profile', 'customer');
  expect(me[1].body).toEqual(me[0].body);
  const directory = await both('get', '/admin/customers?search=01712345678', 'staff');
  expect(directory[1].body).toEqual(directory[0].body);
  expect(directory[1].body.data.total).toBe(1);
  const hidden = await both('get', '/admin/customers', 'customer');
  expect(hidden.map((r) => [r.status, r.body.errorCode])).toEqual([
    [401, 'UNAUTHORIZED'],
    [401, 'UNAUTHORIZED'],
  ]);
});

it('compares public/staff category visibility, stable variant IDs, dates, pagination and filters', async () => {
  for (const [path, realm, expected] of [
    ['/public/products?search=%5BPet%5D&maxPrice=5&inStockOnly=false', undefined, 1],
    ['/public/products?search=%5BPet%5D&maxPrice=5&inStockOnly=true', undefined, 0],
    ['/public/products?inStockOnly=1&page=1&limit=1', undefined, 1],
    ['/admin/products?limit=10', 'staff', 3],
  ] as const) {
    const [left, right] = await both('get', path, realm);
    expect([left.status, right.status]).toEqual([200, 200]);
    const page = (r: request.Response) => ({
      ...r.body.data,
      data: r.body.data.data.map((p: Record<string, unknown>) => ({
        _id: p._id,
        name: p.name,
        createdAt: p.createdAt,
        slug: p.slug,
        stock: p.stock,
        categoryId: p.categoryId,
        isEnabled: p.isEnabled,
        variants: p.variants,
        priceRegular: p.priceRegular,
        priceDiscounted: p.priceDiscounted,
      })),
    });
    expect(page(right)).toEqual(page(left));
    expect(right.body.data.total).toBe(expected);
  }
  const cats = await both('get', '/public/categories');
  expect(cats[1].body.data.map((c: { _id: string }) => c._id)).toEqual(
    cats[0].body.data.map((c: { _id: string }) => c._id),
  );
  const hidden = await both('get', '/public/products/hidden-parent-0');
  expect(hidden.map((r) => r.status)).toEqual([404, 404]);
  const detail = await both('get', '/public/products/variant-parity');
  expect(detail[1].body.data.product.variants).toEqual(detail[0].body.data.product.variants);
});

it('compares cart responses and stock/quantity validation while keeping opaque quote and line tokens local', async () => {
  for (const [method, path, data] of [
    ['get', '/cart', undefined],
    ['post', '/cart/items', input],
    ['patch', '/cart/items', { ...input, quantity: 30 }],
    ['delete', '/cart/items', { productId, variantId }],
  ] as const) {
    const [left, right] = await both(method, path, 'customer', data);
    expect([left.status, right.status]).toEqual([200, 200]);
    const normalize = ({ body }: request.Response) => ({
      ...body,
      data: {
        ...body.data,
        quote: /^[a-f0-9]{64}$/.test(body.data.quote),
        items: body.data.items.map((item: { lineId: string }) => ({
          ...item,
          lineId: /^[a-f0-9]{24}$/.test(item.lineId),
        })),
      },
    });
    expect(normalize(right)).toEqual(normalize(left));
  }
  for (const payload of [
    { ...input, quantity: -1 },
    { ...input, quantity: 11 },
    { ...input, variantId: makePublicId() },
  ]) {
    const [left, right] = await both('post', '/cart/items', 'customer', payload);
    expect([right.status, right.body.errorCode]).toEqual([left.status, left.body.errorCode]);
    expect(right.status).toBeGreaterThanOrEqual(400);
  }
  const wrong = await both('get', '/cart', 'staff');
  expect(wrong.map((r) => r.status)).toEqual([401, 401]);
});

it('compares configured, zero-fee and invalid delivery settings plus invalid boolean parsing', async () => {
  const initial = await both('get', '/settings', 'staff');
  expect(initial.map((r) => r.body.data.deliveryChargeBdt)).toEqual([65.5, 65.5]);
  const zero = await both('patch', '/settings', 'staff', { deliveryChargeBdt: 0 });
  expect(zero.map((r) => [r.status, r.body.data.deliveryChargeBdt])).toEqual([
    [200, 0],
    [200, 0],
  ]);
  const invalid = await both('patch', '/settings', 'staff', { deliveryChargeBdt: -1 });
  expect(invalid.map((r) => [r.status, r.body.errorCode])).toEqual([
    [400, 'VALIDATION_ERROR'],
    [400, 'VALIDATION_ERROR'],
  ]);
  const boolean = await both('get', '/public/products?inStockOnly=no');
  expect(boolean[1].body).toEqual(boolean[0].body);
  expect(boolean[1].status).toBe(400);
});

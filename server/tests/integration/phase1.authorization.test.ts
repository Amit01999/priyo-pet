import { describe, expect, it, vi } from 'vitest';
import type { RequestHandler } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Admin, Cart, Customer, CustomerRefreshToken, Product } from '../../src/models/index.js';
import { signSessionAccess } from '../../src/services/session.service.js';
import { createTestAdmin } from '../helpers/factories.js';

vi.mock('../../src/middlewares/rateLimiters.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/middlewares/rateLimiters.js')>();
  const loginLimiter: RequestHandler = (_req, _res, next) => next();
  return { ...actual, loginLimiter };
});

const app = createApp();

async function register(email: string) {
  const result = await request(app).post('/api/customer/auth/register')
    .send({ email, name: 'Test Customer', password: 'TestCustomer123!' }).expect(201);
  return result;
}

function bearer(response: request.Response): string {
  return `Bearer ${response.body.data.accessToken}`;
}

function customerCookie(result: request.Response): string {
  return (result.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
}

describe('protected identities and ownership', () => {
  it('keeps customer, admin and superadmin authorization separate', async () => {
    const customer = await register('phase1-customer@example.test');
    const loggedIn = await request(app).post('/api/customer/auth/login')
      .send({ email: 'phase1-customer@example.test', password: 'TestCustomer123!' }).expect(200);
    await request(app).get('/api/customer/cart').set('Authorization', bearer(loggedIn)).expect(200);
    await request(app).get('/api/admin/shop/products').set('Authorization', bearer(loggedIn)).expect(401);
    await request(app).get('/api/admin/campaigns').set('Authorization', bearer(loggedIn)).expect(401);

    for (const role of ['admin', 'superadmin'] as const) {
      const staff = await createTestAdmin({ email: `${role}@example.test`, role });
      const login = await request(app).post('/api/admin/auth/login')
        .send({ email: staff.email, password: staff.password }).expect(200);
      expect(login.body.data.admin.role).toBe(role);
      await request(app).get('/api/admin/shop/products').set('Authorization', bearer(login)).expect(200);
      await request(app).get('/api/admin/campaigns').set('Authorization', bearer(login)).expect(200);
      await request(app).get('/api/customer/cart').set('Authorization', bearer(login)).expect(401);
    }
    await request(app).get('/api/customer/auth/me').set('Authorization', bearer(customer)).expect(200);
    await request(app).get('/api/public/shop/products').expect(200);
  });

  it('checks current active accounts for access, login and refresh', async () => {
    const customer = await register('inactive@example.test');
    await Customer.updateOne({ _id: customer.body.data.customer.id }, { isActive: false });
    await request(app).get('/api/customer/cart').set('Authorization', bearer(customer)).expect(401);
    await request(app).patch('/api/customer/auth/profile').set('Authorization', bearer(customer))
      .send({ name: 'Changed after deactivation' }).expect(401);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', customerCookie(customer)).expect(401);
    await request(app).post('/api/customer/auth/login')
      .send({ email: 'inactive@example.test', password: 'TestCustomer123!' }).expect(401);
    const staff = await createTestAdmin({ email: 'inactive-admin@example.test' });
    const login = await request(app).post('/api/admin/auth/login').send({ email: staff.email, password: staff.password }).expect(200);
    await Admin.updateOne({ _id: staff.admin._id }, { isActive: false });
    await request(app).get('/api/admin/shop/products').set('Authorization', bearer(login)).expect(401);
    await request(app).post('/api/admin/auth/refresh')
      .set('Cookie', String(login.headers['set-cookie'][0]).split(';')[0]).expect(401);
    await request(app).post('/api/admin/auth/login').send({ email: staff.email, password: staff.password }).expect(401);
  });

  it('isolates carts and order detail, cancel and invoice by owner', async () => {
    const first = await register('owner@example.test');
    const second = await register('other@example.test');
    const product = await Product.create({
      slug: 'test-collar', name: 'Test collar', stock: 4, priceRegular: 150, priceDiscounted: 100,
    });
    await request(app).post('/api/customer/cart/items').set('Authorization', bearer(first))
      .send({ productId: product.id, quantity: 1 }).expect(200);
    const otherCart = await request(app).get('/api/customer/cart').set('Authorization', bearer(second)).expect(200);
    expect(otherCart.body.data.items).toEqual([]);
    expect(await Cart.countDocuments()).toBe(2);

    const placed = await request(app).post('/api/customer/orders').set('Authorization', bearer(first)).send({
      shippingName: 'Test Customer', shippingPhone: '01700000000', shippingAddress: 'Test address',
      shippingDistrict: 'Test district', paymentReference: 'TEST-PHASE1', paymentConfirmedByUser: true,
    }).expect(201);
    const order = `/api/customer/orders/${placed.body.data._id}`;
    await request(app).get(order).set('Authorization', bearer(first)).expect(200);
    await request(app).get(order).set('Authorization', bearer(second)).expect(404);
    await request(app).patch(`${order}/cancel`).set('Authorization', bearer(second)).expect(404);
    await request(app).get(`${order}/invoice.pdf`).set('Authorization', bearer(second)).expect(404);
    await request(app).patch(`${order}/cancel`).set('Authorization', bearer(first)).expect(200);
  });

  it('rotates one refresh cookie under concurrency and revokes all access for the session on logout', async () => {
    const login = await register('rotation@example.test');
    const cookie = customerCookie(login);
    const sessionId = login.body.data.sessionId;
    const responses = await Promise.all([0, 1].map(() => request(app)
      .post('/api/customer/auth/refresh').set('Cookie', cookie).send({ sessionId })));
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const refreshed = responses.find(response => response.status === 200)!;
    expect(responses.find(response => response.status === 409)?.headers['set-cookie']).toBeUndefined();
    expect(customerCookie(refreshed)).not.toBe(cookie);
    expect(refreshed.body.data.sessionId).toBe(sessionId);
    expect(await CustomerRefreshToken.countDocuments()).toBe(1);
    await request(app).get('/api/customer/auth/me').set('Authorization', bearer(refreshed)).expect(200);

    await request(app).post('/api/customer/auth/logout').set('Authorization', bearer(refreshed))
      .send({ sessionId }).expect(200);
    await request(app).get('/api/customer/cart').set('Authorization', bearer(login)).expect(401);
    await request(app).get('/api/customer/cart').set('Authorization', bearer(refreshed)).expect(401);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', customerCookie(refreshed)).expect(401);
  });

  it('does not adopt or revoke a different cookie session using a stale browser session ID', async () => {
    const first = await register('first@example.test');
    const second = await register('second@example.test');
    const secondCookie = customerCookie(second);
    const data = { sessionId: first.body.data.sessionId };
    await request(app).post('/api/customer/auth/refresh').set('Cookie', secondCookie).send(data).expect(401);
    const logout = await request(app).post('/api/customer/auth/logout').set('Cookie', secondCookie)
      .set('Authorization', bearer(first)).send(data).expect(200);
    expect(logout.headers['set-cookie']).toBeUndefined();
    await request(app).get('/api/customer/auth/me').set('Authorization', bearer(first)).expect(401);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', secondCookie).expect(200);
  });

  it('rejects expired access, expired sessions and refresh credentials used as bearer tokens', async () => {
    const login = await register('expiry@example.test');
    const { customer, sessionId } = login.body.data;
    const previousExpiry = env.JWT_ACCESS_EXPIRES_IN;
    let accessToken: string;
    try {
      env.JWT_ACCESS_EXPIRES_IN = '-1s';
      accessToken = signSessionAccess('customer', customer.id, sessionId);
    } finally {
      env.JWT_ACCESS_EXPIRES_IN = previousExpiry;
    }
    await request(app).get('/api/customer/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(401);
    const cookie = customerCookie(login);
    const refresh = cookie.slice(cookie.indexOf('=') + 1);
    await request(app).get('/api/customer/auth/me').set('Authorization', `Bearer ${refresh}`).expect(401);
    await CustomerRefreshToken.updateOne({ _id: sessionId }, { expiresAt: new Date(0) });
    await request(app).get('/api/customer/auth/me').set('Authorization', bearer(login)).expect(401);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', cookie).expect(401);
  });
});

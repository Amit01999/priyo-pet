import { describe, expect, it, vi } from 'vitest';
import type { RequestHandler } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Customer, CustomerRefreshToken } from '../../src/models/index.js';
import { invalidateAccountSessions, setAccountActive } from '../../src/services/accountLifecycle.service.js';
import { createTestAdmin } from '../helpers/factories.js';

vi.mock('../../src/middlewares/rateLimiters.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/middlewares/rateLimiters.js')>();
  const loginLimiter: RequestHandler = (_req, _res, next) => next();
  return { ...actual, loginLimiter };
});

const app = createApp();
const password = 'LocalLifecycleTest123!';
type Domain = 'admin' | 'customer';

function credentials(result: request.Response) {
  const cookies = result.headers['set-cookie'] as unknown as string[];
  return { access: `Bearer ${result.body.data.accessToken}`, cookie: cookies[0].split(';')[0] };
}

async function login(domain: Domain, email: string) {
  return request(app).post(`/api/${domain}/auth/login`).send({ email, password }).expect(200);
}

async function register(email: string) {
  return request(app).post('/api/customer/auth/register')
    .send({ email, password, name: 'Lifecycle Test Customer' }).expect(201);
}

async function expectRejected(domain: Domain, session: ReturnType<typeof credentials>) {
  await request(app).get(`/api/${domain}/auth/me`).set('Authorization', session.access).expect(401);
  await request(app).post(`/api/${domain}/auth/refresh`).set('Cookie', session.cookie).expect(401);
}

describe('account session lifecycle', () => {
  it.each(['admin', 'superadmin'] as const)('invalidates both devices for a deactivated %s', async role => {
    const { admin, email } = await createTestAdmin({ email: `${role}@lifecycle.test`, password, role });
    const accountId = String(admin._id);
    const devices = [credentials(await login('admin', email)), credentials(await login('admin', email))];
    await Promise.all(devices.map(device =>
      request(app).get('/api/admin/auth/me').set('Authorization', device.access).expect(200)
    ));

    expect(await setAccountActive('admin', accountId, false)).toBe(true);
    await expectRejected('admin', devices[0]);
    expect(await setAccountActive('admin', accountId, true)).toBe(true);
    for (const device of devices) await expectRejected('admin', device);

    const fresh = await login('admin', email);
    expect(fresh.body.data.admin.role).toBe(role);
    await request(app).get('/api/admin/auth/me').set('Authorization', credentials(fresh).access).expect(200);
  });

  it('invalidates every customer device across reactivation and preserves an unrelated customer', async () => {
    const email = 'multiple-devices@lifecycle.test';
    const initial = await register(email);
    const accountId = initial.body.data.customer.id;
    const devices = [credentials(initial), credentials(await login('customer', email))];
    const unrelated = credentials(await register('unrelated@lifecycle.test'));
    expect(await setAccountActive('customer', accountId, false)).toBe(true);
    expect(await setAccountActive('customer', accountId, true)).toBe(true);
    // No request during the disabled period is required to invalidate these sessions.
    for (const device of devices) await expectRejected('customer', device);

    const fresh = credentials(await login('customer', email));
    await request(app).get('/api/customer/cart').set('Authorization', fresh.access).expect(200);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', fresh.cookie).expect(200);
    await request(app).get('/api/customer/cart').set('Authorization', unrelated.access).expect(200);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', unrelated.cookie).expect(200);
  });

  it('accepts existing generation-zero sessions until explicit account-wide invalidation', async () => {
    const email = 'existing@lifecycle.test';
    const initial = await register(email);
    const { customer, sessionId } = initial.body.data;
    await Customer.updateOne({ _id: customer.id }, { $unset: { sessionGeneration: 1 } });
    await CustomerRefreshToken.updateOne({ _id: sessionId }, { $unset: { accountGeneration: 1 } });
    const existing = credentials(initial);
    await request(app).get('/api/customer/auth/me').set('Authorization', existing.access).expect(200);
    const rotated = credentials(await request(app).post('/api/customer/auth/refresh').set('Cookie', existing.cookie).expect(200));
    expect(await invalidateAccountSessions('customer', customer.id)).toBe(true);
    expect(await Customer.exists({ _id: customer.id, isActive: true })).not.toBeNull();
    await expectRejected('customer', rotated);
    const fresh = credentials(await login('customer', email));
    await request(app).get('/api/customer/auth/me').set('Authorization', fresh.access).expect(200);
  });

  it('rejects a refresh whose account is disabled and re-enabled while rotation is in flight', async () => {
    const initial = await register('concurrent@lifecycle.test');
    const accountId = initial.body.data.customer.id;
    const session = credentials(initial);
    let rotationStarted!: () => void;
    let resumeRotation!: () => void;
    const started = new Promise<void>(resolve => { rotationStarted = resolve; });
    const resume = new Promise<void>(resolve => { resumeRotation = resolve; });
    const updateOne = CustomerRefreshToken.collection.updateOne.bind(CustomerRefreshToken.collection);
    const rotation = vi.spyOn(CustomerRefreshToken.collection, 'updateOne').mockImplementationOnce(async (...args) => {
      rotationStarted();
      await resume;
      return updateOne(...args);
    });
    const refresh = request(app).post('/api/customer/auth/refresh').set('Cookie', session.cookie).then(result => result);

    try {
      await Promise.race([started, refresh.then(result => { throw new Error(`Refresh finished before rotation with HTTP ${result.status}`); })]);
      await setAccountActive('customer', accountId, false);
      await setAccountActive('customer', accountId, true);
    } finally {
      resumeRotation();
      await refresh;
      rotation.mockRestore();
    }
    const result = await refresh;
    expect(result.status).toBe(401);
    expect(result.headers['set-cookie']).toBeUndefined();
    await expectRejected('customer', session);
  });

  it('honors a bound logout retry without sending a cookie deletion', async () => {
    const first = await register('offline-first@lifecycle.test');
    const second = await register('offline-second@lifecycle.test');
    const sessionId = first.body.data.sessionId;
    const firstSession = credentials(first);
    const secondSession = credentials(second);
    const retry = (cookie: string) => request(app).post('/api/customer/auth/logout')
      .set('Cookie', cookie).send({ sessionId, preserveCookie: true });

    await request(app).post('/api/customer/auth/logout')
      .set('Cookie', secondSession.cookie).send({ preserveCookie: true }).expect(400);
    expect((await retry(secondSession.cookie).expect(200)).headers['set-cookie']).toBeUndefined();
    await request(app).get('/api/customer/auth/me').set('Authorization', firstSession.access).expect(200);
    expect((await retry(firstSession.cookie).expect(200)).headers['set-cookie']).toBeUndefined();
    await expectRejected('customer', firstSession);
    await request(app).post('/api/customer/auth/refresh').set('Cookie', secondSession.cookie).expect(200);
  });
});

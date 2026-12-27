import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import staffRouter from '../../src/routes/admin/auth.routes.js';
import customerRouter from '../../src/routes/customer/auth.routes.js';
import { Admin } from '../../src/models/Admin.model.js';
import { Customer } from '../../src/models/Customer.model.js';
import { asyncHandler } from '../../src/middlewares/asyncHandler.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { Unauthorized } from '../../src/errors/httpErrors.js';
import { registerSchema, customerLoginSchema } from '../../src/validators/customerAuth.validators.js';
import { loginSchema } from '../../src/validators/auth.validators.js';
import { expectedSessionId, logoutRequest } from '../../src/utils/sessionRequest.js';
import { hashToken } from '../../src/utils/tokens.js';
import { CustomerRefreshToken } from '../../src/models/CustomerRefreshToken.model.js';
import { createIdentityFixture, type IdentityFixture } from './identityFixture.js';

vi.mock('../../src/config/env.js', async () => {
  const { randomBytes: bytes } = await import('node:crypto');
  return {
    isProduction: false,
    isTest: true,
    env: {
      JWT_ACCESS_SECRET: bytes(32).toString('hex'),
      JWT_ACCESS_EXPIRES_IN: '15m',
      REFRESH_TOKEN_EXPIRES_IN_DAYS: 7,
    },
  };
});

const password = randomBytes(18).toString('hex');
let pg: IdentityFixture;
let hash: string;
let mongod: MongoMemoryServer | undefined;
let mongoApp: express.Express;
let pgApp: express.Express;

function app() {
  const instance = express();
  instance.use(express.json(), cookieParser());
  return instance;
}

// This adapter exists only in the test suite. It uses the real request validators
// and error handler but deliberately exercises the new service via the legacy DTOs.
function createPgHarness(auth: IdentityFixture['auth']) {
  const instance = app();
  for (const realm of ['staff', 'customer'] as const) {
    const isStaff = realm === 'staff';
    const path = isStaff ? '/api/admin/auth' : '/api/customer/auth';
    const cookieName = isStaff ? 'refreshToken' : 'customerRefreshToken';
    const user = isStaff ? 'admin' : 'customer';
    const validator = isStaff ? loginSchema : customerLoginSchema;
    const cookie = { path, httpOnly: true, sameSite: 'lax' as const };
    const router = express.Router();
    router.use((_req, res, next) => {
      res.setHeader('Cache-Control', 'private, no-store');
      next();
    });
    const bearer = (header?: string) => (header?.startsWith('Bearer ') ? header.slice(7) : undefined);

    router.post(
      '/login',
      asyncHandler(async (req, res) => {
        const input = validator.parse(req.body);
        const result = await auth.login(realm, input.email, input.password);
        if (result.kind !== 'session') throw Unauthorized();
        await auth.logout(realm, req.cookies[cookieName]);
        res.cookie(cookieName, result.refreshToken, { ...cookie, maxAge: 7 * 86_400_000 });
        res.json({
          success: true,
          message: 'Logged in',
          data: {
            [user]: result.user,
            accessToken: result.accessToken,
            sessionId: result.sessionId,
          },
        });
      }),
    );
    if (!isStaff) {
      router.post(
        '/register',
        asyncHandler(async (req, res) => {
          const result = await auth.registerCustomer(registerSchema.parse(req.body));
          await auth.logout(realm, req.cookies[cookieName]);
          res.cookie(cookieName, result.refreshToken, { ...cookie, maxAge: 7 * 86_400_000 });
          res.status(201).json({
            success: true,
            message: 'Account created',
            data: {
              customer: result.user,
              accessToken: result.accessToken,
              sessionId: result.sessionId,
            },
          });
        }),
      );
    }
    router.get(
      '/me',
      asyncHandler(async (req, res) => {
        const access = bearer(req.headers.authorization);
        if (!access) throw Unauthorized('Missing access token');
        res.json({ success: true, data: { [user]: await auth.authenticate(realm, access) } });
      }),
    );
    router.post(
      '/refresh',
      asyncHandler(async (req, res) => {
        const result = await auth.refresh(realm, req.cookies[cookieName], expectedSessionId(req));
        res.cookie(cookieName, result.refreshToken, { ...cookie, maxAge: 7 * 86_400_000 });
        res.json({
          success: true,
          message: 'Session refreshed',
          data: {
            [user]: result.user,
            accessToken: result.accessToken,
            sessionId: result.sessionId,
          },
        });
      }),
    );
    router.post(
      '/logout',
      asyncHandler(async (req, res) => {
        const { sessionId, preserveCookie } = logoutRequest(req);
        const clear = await auth.logout(
          realm,
          req.cookies[cookieName],
          sessionId,
          bearer(req.headers.authorization),
        );
        if (clear && !preserveCookie) res.clearCookie(cookieName, cookie);
        res.json({ success: true, message: 'Logged out' });
      }),
    );
    instance.use(path, router);
  }
  return instance.use(errorHandler);
}

beforeAll(async () => {
  pg = await createIdentityFixture();
  hash = await bcrypt.hash(password, 4);
  mongod = await MongoMemoryServer.create({
    instance: { storageEngine: 'wiredTiger', launchTimeout: 30_000 },
    binary: { version: '7.0.24' },
  });
  await mongoose.connect(mongod.getUri());
  await Promise.all([Admin.init(), Customer.init(), CustomerRefreshToken.init()]);
  mongoApp = app();
  mongoApp.use('/api/admin/auth', staffRouter).use('/api/customer/auth', customerRouter).use(errorHandler);
  pgApp = createPgHarness(pg.auth);
}, 60_000);

afterAll(async () => {
  try {
    await mongoose.disconnect();
    await mongod?.stop();
  } finally {
    await pg?.dispose();
  }
});

const customerPath = '/api/customer/auth';
const adminPath = '/api/admin/auth';

function descriptor(response: request.Response, user: string) {
  const payload = response.body.data;
  const cookies = String(response.headers['set-cookie'] ?? '');
  return {
    status: response.status,
    success: response.body.success,
    message: response.body.message,
    userKeys: Object.keys(payload[user]).sort(),
    keys: Object.keys(payload).sort(),
    idCompatible: /^[a-f0-9]{24}$/.test(payload[user].id),
    sessionCompatible: /^[a-f0-9]{24}$/.test(payload.sessionId),
    cookie: cookies.split('=')[0],
    httpOnly: cookies.includes('HttpOnly'),
    cookieScope: cookies.includes('Path=' + (user === 'admin' ? adminPath : customerPath)),
    sameSite: cookies.includes('SameSite=Lax'),
    private: response.headers['cache-control'],
  };
}

it('matches customer registration, mobile normalization, DTO fields and duplicate-email response', async () => {
  const a = { name: 'Parity Customer', email: 'reg@example.test', password, phone: '+8801712345678' };
  const responses = await Promise.all(
    [mongoApp, pgApp].map((instance) =>
      request(instance)
        .post(customerPath + '/register')
        .send(a),
    ),
  );
  expect(responses.every((response) => response.status === 201)).toBe(true);
  expect(descriptor(responses[1], 'customer')).toEqual(descriptor(responses[0], 'customer'));
  expect(responses[1].body.data.customer.phone).toBe(responses[0].body.data.customer.phone);
  const repeated = await Promise.all(
    [mongoApp, pgApp].map((instance) =>
      request(instance)
        .post(customerPath + '/register')
        .send(a),
    ),
  );
  expect(repeated.map((resp) => resp.status)).toEqual([409, 409]);
  expect(repeated[1].body).toEqual(repeated[0].body);
});

it.each(['admin', 'superadmin'] as const)(
  'matches %s login and current-account DTO using the same legacy id',
  async (role) => {
    const row = await pg.legacy({ hash, realm: 'staff', role });
    await Admin.create({
      _id: row.publicId,
      email: row.email,
      name: 'Fixture Person',
      passwordHash: hash,
      role,
    });
    const clients = [request.agent(mongoApp), request.agent(pgApp)];
    const results = await Promise.all(
      clients.map((client) => client.post(adminPath + '/login').send({ email: row.email, password })),
    );
    expect(results.map((resp) => resp.status)).toEqual([200, 200]);
    expect(descriptor(results[1], 'admin')).toEqual(descriptor(results[0], 'admin'));
    const me = await Promise.all(
      [mongoApp, pgApp].map((instance, i) =>
        request(instance)
          .get(adminPath + '/me')
          .set('Authorization', 'Bearer ' + results[i].body.data.accessToken),
      ),
    );
    expect(me[1].body).toEqual(me[0].body);
    expect(me[1].body.data.admin).toMatchObject({ id: row.publicId, role });
    const refreshed = await Promise.all(
      clients.map((client, i) =>
        client.post(adminPath + '/refresh').send({ sessionId: results[i].body.data.sessionId }),
      ),
    );
    expect(refreshed.map((resp) => resp.status)).toEqual([200, 200]);
    expect(descriptor(refreshed[1], 'admin')).toEqual(descriptor(refreshed[0], 'admin'));
    const logout = await Promise.all(clients.map((client) => client.post(adminPath + '/logout')));
    expect(logout.map((resp) => resp.status)).toEqual([200, 200]);
    expect(logout[1].body).toEqual(logout[0].body);
  },
);

it('matches customer login, refresh, /me, targeted logout and subsequent 401 status', async () => {
  const row = await pg.legacy({ hash });
  await Customer.create({ _id: row.publicId, email: row.email, name: 'Fixture Person', passwordHash: hash });
  const clients = [request.agent(mongoApp), request.agent(pgApp)];
  const login = await Promise.all(
    clients.map((client) => client.post(customerPath + '/login').send({ email: row.email, password })),
  );
  expect(login.map((resp) => resp.status)).toEqual([200, 200]);
  expect(descriptor(login[1], 'customer')).toEqual(descriptor(login[0], 'customer'));
  const fresh = await Promise.all(
    clients.map((client, i) =>
      client.post(customerPath + '/refresh').send({ sessionId: login[i].body.data.sessionId }),
    ),
  );
  expect(fresh.map((resp) => resp.status)).toEqual([200, 200]);
  expect(descriptor(fresh[1], 'customer')).toEqual(descriptor(fresh[0], 'customer'));
  const getMe = () =>
    Promise.all(
      clients.map((client, i) =>
        client.get(customerPath + '/me').set('Authorization', 'Bearer ' + fresh[i].body.data.accessToken),
      ),
    );
  const profiles = await getMe();
  expect(profiles[1].body).toEqual(profiles[0].body);
  const logout = await Promise.all(
    clients.map((client, i) =>
      client.post(customerPath + '/logout').send({ sessionId: fresh[i].body.data.sessionId }),
    ),
  );
  expect(logout.map((resp) => resp.status)).toEqual([200, 200]);
  expect(logout[1].body).toEqual(logout[0].body);
  expect((await getMe()).map((resp) => [resp.status, resp.body.errorCode])).toEqual([
    [401, 'UNAUTHORIZED'],
    [401, 'UNAUTHORIZED'],
  ]);
});

it('matches validation errors, missing tokens and disabled passwords', async () => {
  const row = await pg.legacy({ hash, active: false });
  await Customer.create({
    _id: row.publicId,
    email: row.email,
    name: 'Fixture Person',
    passwordHash: hash,
    isActive: false,
  });
  for (const path of [
    customerPath + '/register',
    customerPath + '/login',
    adminPath + '/login',
    adminPath + '/refresh',
  ]) {
    const responses = await Promise.all(
      [mongoApp, pgApp].map((instance) => request(instance).post(path).send({ sessionId: 'bad' })),
    );
    expect(responses.map((resp) => resp.status)).toEqual([400, 400]);
    expect(responses[1].body).toEqual(responses[0].body);
  }
  const login = await Promise.all(
    [mongoApp, pgApp].map((instance) =>
      request(instance)
        .post(customerPath + '/login')
        .send({ email: row.email, password }),
    ),
  );
  expect(login.map((resp) => resp.status)).toEqual([401, 401]);
  expect(login[1].body).toEqual(login[0].body);
  const missing = await Promise.all(
    [mongoApp, pgApp].map((instance) => request(instance).get(adminPath + '/me')),
  );
  expect(missing.map((resp) => resp.status)).toEqual([401, 401]);
  expect(missing[1].body).toEqual(missing[0].body);
});

it('matches expired refresh status while refusing Mongo-issued credentials in PostgreSQL', async () => {
  const row = await pg.legacy({ hash });
  await Customer.create({ _id: row.publicId, email: row.email, name: 'Fixture Person', passwordHash: hash });
  const client = request.agent(mongoApp);
  const login = await client.post(customerPath + '/login').send({ email: row.email, password });
  expect(login.status).toBe(200);
  const rejected = await request(pgApp)
    .get(customerPath + '/me')
    .set('Authorization', 'Bearer ' + login.body.data.accessToken);
  expect(rejected.status).toBe(401);
  const cookie = String(login.headers['set-cookie']).split(';')[0].split('=')[1];
  await CustomerRefreshToken.updateOne({ tokenHash: hashToken(cookie) }, { expiresAt: new Date(0) });
  const mongoExpired = await client.post(customerPath + '/refresh');
  const pgClient = request.agent(pgApp);
  const pgLogin = await pgClient.post(customerPath + '/login').send({ email: row.email, password });
  expect(pgLogin.status).toBe(200);
  const oldTime = pg.time.now;
  pg.time.now += pg.settings.refreshMs + 1;
  try {
    const pgExpired = await pgClient.post(customerPath + '/refresh');
    expect([mongoExpired.status, pgExpired.status]).toEqual([401, 401]);
    expect(pgExpired.body).toEqual(mongoExpired.body);
  } finally {
    pg.time.now = oldTime;
  }
});

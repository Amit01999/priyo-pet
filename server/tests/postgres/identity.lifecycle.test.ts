import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createIdentityFixture, requireSession, type IdentityFixture } from './identityFixture.js';
import { createIdentityService } from '../../src/db/postgres/identity/service.js';
import { identityIssuer, makePublicId } from '../../src/db/postgres/identity/tokens.js';
import type { IdentityRepository } from '../../src/db/postgres/identity/repository.js';
import { migrateIdentity } from '../../src/db/postgres/identity/migrate.js';
import { importLegacyIdentity } from '../../src/db/postgres/identity/legacy.js';

let f: IdentityFixture;
let hash: string;
const password = randomBytes(18).toString('hex');
beforeAll(async () => {
  f = await createIdentityFixture();
  hash = await bcrypt.hash(password, 4);
});
afterAll(async () => f?.dispose());

it('applies the real identity migration and replays with one entry, independently of the foundation journal', async () => {
  await migrateIdentity(f.pool);
  const first = await f.pool.query(
    'SELECT hash, created_at::text FROM priyopet_identity_migrations.__drizzle_migrations',
  );
  await migrateIdentity(f.pool);
  const repeated = await f.pool.query(
    'SELECT hash, created_at::text FROM priyopet_identity_migrations.__drizzle_migrations',
  );
  expect(first.rows).toHaveLength(1);
  expect(repeated.rows).toEqual(first.rows);
  const tables = await f.pool.query(
    "SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='priyopet_identity'",
  );
  expect(tables.rows[0].count).toBe(7);
});

it('preserves same email and identical ObjectId across realms without merging either account', async () => {
  const customer = await f.legacy({ hash, phone: '01000001010' });
  const staff = await f.legacy({
    hash,
    realm: 'staff',
    role: 'superadmin',
    id: customer.publicId,
    email: customer.email,
  });
  const c = requireSession(await f.auth.login('customer', customer.email, password));
  const s = requireSession(await f.auth.login('staff', staff.email, password));
  expect(c.user).toMatchObject({ id: customer.publicId, phone: '01000001010', address: '', district: '' });
  expect(s.user).toMatchObject({ id: staff.publicId, role: 'superadmin' });
  expect(staff.id).not.toBe(customer.id);
  await expect(f.auth.authenticate('staff', c.accessToken)).rejects.toMatchObject({ statusCode: 401 });
  await expect(f.auth.authenticate('customer', s.accessToken)).rejects.toMatchObject({ statusCode: 401 });
  await expect(f.auth.refresh('staff', c.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  expect(await f.auth.authenticate('customer', c.accessToken)).toEqual(c.user);
});

it('rejects wrong issuer, audience, purpose, algorithm, absent expiry and unknown session', async () => {
  const account = await f.legacy({ hash });
  const session = requireSession(await f.auth.login('customer', account.email, password));
  const iat = Math.floor(f.time.now / 1000);
  const claims = {
    sub: account.publicId,
    sid: session.sessionId,
    aud: 'priyopet-pg:customer',
    iss: identityIssuer,
    realm: 'customer',
    purpose: 'access',
    iat,
    exp: iat + 60,
  };
  const { exp: _expiry, ...noExpiry } = claims;
  expect(_expiry).toBeGreaterThan(iat);
  for (const payload of [
    { ...claims, iss: 'priyopet' },
    { ...claims, aud: 'priyopet-pg:staff' },
    { ...claims, purpose: 'challenge' },
    noExpiry,
    { ...claims, sid: makePublicId() },
  ]) {
    await expect(
      f.auth.authenticate('customer', jwt.sign(payload, f.settings.accessKey)),
    ).rejects.toMatchObject({ statusCode: 401 });
  }
  await expect(
    f.auth.authenticate('customer', jwt.sign(claims, f.settings.accessKey, { algorithm: 'HS384' })),
  ).rejects.toMatchObject({ statusCode: 401 });
});

it('enforces independent access and refresh expiration', async () => {
  const account = await f.legacy({ hash });
  const now = f.time.now;
  const auth = createIdentityService(f.repository, { ...f.settings, accessSeconds: 1, refreshMs: 5000 });
  const session = requireSession(await auth.login('customer', account.email, password));
  f.time.now += 2000;
  await expect(auth.authenticate('customer', session.accessToken)).rejects.toMatchObject({ statusCode: 401 });
  expect((await auth.refresh('customer', session.refreshToken)).sessionId).toBe(session.sessionId);
  f.time.now += 5001;
  await expect(auth.refresh('customer', session.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  f.time.now = now;
});

it('permits one refresh, returns a conflict during the race and revokes a replay after its own grace window', async () => {
  const a = await f.legacy({ hash });
  const s = requireSession(await f.auth.login('customer', a.email, password));
  const results = await Promise.allSettled([
    f.auth.refresh('customer', s.refreshToken),
    f.auth.refresh('customer', s.refreshToken),
  ]);
  expect(results.map((v) => v.status).sort()).toEqual(['fulfilled', 'rejected']);
  const rejected = results.find((v) => v.status === 'rejected');
  expect(rejected?.reason).toMatchObject({ statusCode: 409, errorCode: 'REFRESH_CONFLICT' });
  const winner = results.find((v) => v.status === 'fulfilled')!.value;
  f.time.now += 5100;
  const later = await f.auth.refresh('customer', winner.refreshToken);
  await expect(f.auth.refresh('customer', s.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  expect((await f.session(s.sessionId)).revokedAt).not.toBeNull();
  await expect(f.auth.authenticate('customer', later.accessToken)).rejects.toMatchObject({ statusCode: 401 });
});

it.each(['customer', 'staff'] as const)(
  'revokes all %s devices permanently after deactivation and permits fresh sign-in',
  async (realm) => {
    const account = await f.legacy({ hash, realm });
    const other = await f.legacy({ hash, realm });
    const unrelated = requireSession(await f.auth.login(realm, other.email, password));
    const devices = await Promise.all(
      [1, 2].map(async () => requireSession(await f.auth.login(realm, account.email, password))),
    );
    await f.auth.setActive(account, false);
    await expect(f.auth.login(realm, account.email, password)).rejects.toMatchObject({ statusCode: 401 });
    await f.auth.setActive(account, true);
    for (const old of devices) {
      await expect(f.auth.authenticate(realm, old.accessToken)).rejects.toMatchObject({ statusCode: 401 });
      await expect(f.auth.refresh(realm, old.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
      expect((await f.session(old.sessionId)).revokedAt).not.toBeNull();
    }
    const fresh = requireSession(await f.auth.login(realm, account.email, password));
    expect(await f.auth.authenticate(realm, fresh.accessToken)).toEqual(fresh.user);
    expect(await f.auth.authenticate(realm, unrelated.accessToken)).toEqual(unrelated.user);
    expect((await f.repository.read.findAccount(account))?.generation).toBe(1);
  },
);

it('makes repeated logout idempotent and leaves the replacement cookie and session intact', async () => {
  const a = await f.legacy({ hash });
  const b = await f.legacy({ hash });
  const old = requireSession(await f.auth.login('customer', a.email, password));
  const fresh = requireSession(await f.auth.login('customer', b.email, password));
  expect(await f.auth.logout('customer', fresh.refreshToken, old.sessionId, old.accessToken)).toBe(false);
  const revokedAt = (await f.session(old.sessionId)).revokedAt;
  expect(revokedAt).not.toBeNull();
  await f.auth.logout('customer', old.refreshToken, old.sessionId, old.accessToken);
  expect((await f.session(old.sessionId)).revokedAt).toEqual(revokedAt);
  expect(await f.auth.authenticate('customer', fresh.accessToken)).toEqual(fresh.user);
});

it('enforces concurrent registration uniqueness and permits shared phone numbers', async () => {
  const email = makePublicId() + '@example.test';
  const input = { name: 'Fixture Person', email, password, phone: '01700009999' };
  const results = await Promise.allSettled([f.auth.registerCustomer(input), f.auth.registerCustomer(input)]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')?.reason).toMatchObject({
    statusCode: 409,
    errorCode: 'EMAIL_IN_USE',
  });
  const rows = await f.db.select().from(f.tables.accounts).where(eq(f.tables.accounts.email, email));
  expect(rows).toHaveLength(1);
  expect(
    await f.db.select().from(f.tables.sessions).where(eq(f.tables.sessions.accountId, rows[0].id)),
  ).toHaveLength(1);
  expect((await f.auth.registerCustomer({ ...input, email: 'shared-' + email })).user.id).not.toBe(
    rows[0].publicId,
  );
});

it('rolls back account, credential and session if auditing fails', async () => {
  const broken: IdentityRepository = {
    read: f.repository.read,
    transaction: (fn) =>
      f.repository.transaction((tx) =>
        fn({
          ...tx,
          audit: async (row) => {
            if (row.event === 'login.succeeded') throw new Error('Synthetic storage failure');
            await tx.audit(row);
          },
        }),
      ),
  };
  const email = makePublicId() + '@example.test';
  const before = (await f.db.select({ id: f.tables.sessions.id }).from(f.tables.sessions)).length;
  await expect(
    f.service(broken).registerCustomer({ name: 'Rollback Fixture', email, password }),
  ).rejects.toThrow('Synthetic storage failure');
  expect(await f.repository.read.findEmail('customer', email)).toBeUndefined();
  expect((await f.db.select({ id: f.tables.sessions.id }).from(f.tables.sessions)).length).toBe(before);
});

it('revokes sessions on password change and rejects a second sensitive update based on the old session', async () => {
  const a = await f.legacy({ hash });
  const s = requireSession(await f.auth.login('customer', a.email, password));
  const next = randomBytes(18).toString('hex');
  const outcomes = await Promise.allSettled([
    f.auth.changePassword('customer', s.accessToken, password, next),
    f.auth.changePassword('customer', s.accessToken, password, next),
  ]);
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect((await f.repository.read.findAccount(a))?.generation).toBe(1);
  expect((await f.session(s.sessionId)).revokedAt).not.toBeNull();
  await expect(f.auth.login('customer', a.email, password)).rejects.toMatchObject({ statusCode: 401 });
  expect(requireSession(await f.auth.login('customer', a.email, next)).user.id).toBe(a.publicId);
});

it('keeps audit events append-only and does not record identity inputs on unknown sign-in', async () => {
  const email = makePublicId() + '@example.test';
  await expect(f.auth.login('customer', email, password)).rejects.toMatchObject({ statusCode: 401 });
  const rows = await f.db.select().from(f.tables.audit).where(eq(f.tables.audit.event, 'login.failed'));
  expect(
    rows.some((row) => row.subjectId === null && row.actorId === null && row.actorKind === 'anonymous'),
  ).toBe(true);
  expect(JSON.stringify(rows).includes(email)).toBe(false);
  const qualified = '"' + f.schema + '"."security_events"';
  for (const query of [
    'UPDATE ' + qualified + ' SET event=event',
    'DELETE FROM ' + qualified,
    'TRUNCATE ' + qualified,
  ]) {
    await expect(f.pool.query(query)).rejects.toMatchObject({ code: '42501' });
  }
});

it('repeats a legacy import without changing identity and reports conflicting normalized email or role', async () => {
  const id = makePublicId();
  const input = {
    _id: id,
    source: 'customers',
    name: 'Migration Example',
    email: id.toUpperCase() + '@EXAMPLE.TEST',
    passwordHash: hash,
    sessionGeneration: 7,
  };
  const first = await importLegacyIdentity(f.repository, input);
  const repeat = await importLegacyIdentity(f.repository, input);
  expect(first.status).toBe('imported');
  expect(repeat).toMatchObject({ ...first, status: 'existing' });
  expect(await f.repository.read.findAccount({ realm: 'customer', publicId: id })).toMatchObject({
    active: false,
    generation: 7,
    publicId: id,
    legacyId: id,
    phone: null,
    address: null,
  });
  expect(await importLegacyIdentity(f.repository, { ...input, _id: makePublicId() })).toEqual({
    status: 'review',
    reason: 'conflicting_identity',
  });
  expect(await importLegacyIdentity(f.repository, { ...input, source: 'admins' })).toEqual({
    status: 'review',
    reason: 'invalid_role',
  });
  expect(await importLegacyIdentity(f.repository, { ...input, email: 'other@example.test' })).toEqual({
    status: 'review',
    reason: 'conflicting_id',
  });
});

it('preserves supported historic bcrypt hashes while omitting active and revoked Mongo-style sessions', async () => {
  for (const prefix of ['2a', '2b', '2y']) {
    const id = makePublicId();
    const email = id + '@example.test';
    const timestamp = new Date('2024-06-01T00:00:00Z');
    const sessions = [
      { _id: makePublicId(), customerId: id, accountGeneration: 4, revokedAt: null },
      { _id: makePublicId(), customerId: id, accountGeneration: 3, revokedAt: timestamp },
    ];
    const result = await importLegacyIdentity(f.repository, {
      _id: id,
      source: 'customers',
      name: 'Legacy Fixture',
      email,
      isActive: true,
      passwordHash: '$' + prefix + hash.slice(3),
      sessionGeneration: 4,
      createdAt: timestamp,
      sessions,
    });
    expect(result.status).toBe('imported');
    const account = await f.repository.read.findAccount({ realm: 'customer', publicId: id });
    expect(account).toMatchObject({ publicId: id, generation: 4, createdAt: timestamp });
    if (!account) throw new Error('Expected imported account');
    const targetSessions = await f.db.select().from(f.tables.sessions).where(eq(f.tables.sessions.accountId, account.id));
    expect(targetSessions).toHaveLength(0);
    expect(requireSession(await f.auth.login('customer', email, password)).user.id).toBe(id);
  }
});

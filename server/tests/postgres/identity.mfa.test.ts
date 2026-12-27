import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createIdentityFixture,
  requireChallenge,
  requireSession,
  type IdentityFixture,
} from './identityFixture.js';

let f: IdentityFixture;
let hash: string;
const password = randomBytes(18).toString('hex');
beforeAll(async () => {
  f = await createIdentityFixture();
  hash = await bcrypt.hash(password, 4);
});
afterAll(async () => f?.dispose());

function otp(base32: string) {
  return new TOTP({ secret: Secret.fromBase32(base32), algorithm: 'SHA1', period: 30, digits: 6 }).generate({
    timestamp: f.time.now,
  });
}

async function enroll(role: 'admin' | 'superadmin' = 'admin') {
  const account = await f.legacy({ realm: 'staff', role, hash });
  const old = requireSession(await f.auth.login('staff', account.email, password));
  const pending = await f.auth.beginEnrollment(old.accessToken, password);
  const result = await f.auth.confirmEnrollment(account, pending.enrollmentToken, otp(pending.secret));
  return { account, old, pending, ...result };
}

it.each(['admin', 'superadmin'] as const)(
  'enrolls %s and requires a live factor before issuing credentials thereafter',
  async (role) => {
    const { account, old, pending, recoveryCodes } = await enroll(role);
    expect(recoveryCodes).toHaveLength(8);
    const [factor] = await f.db
      .select()
      .from(f.tables.factors)
      .where(eq(f.tables.factors.accountId, account.id));
    expect(factor.status).toBe('active');
    expect(Boolean(factor.sealedSecret && !factor.sealedSecret.includes(pending.secret))).toBe(true);
    expect(factor.enrollmentHash).toBeNull();
    const stored = await f.db
      .select()
      .from(f.tables.recoveryCodes)
      .where(eq(f.tables.recoveryCodes.factorId, factor.id));
    expect(stored.length).toBe(8);
    expect(stored.some((record) => recoveryCodes.includes(record.digest))).toBe(false);
    expect((await f.session(old.sessionId)).revokedAt).not.toBeNull();
    await expect(f.auth.refresh('staff', old.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    const login = requireChallenge(await f.auth.login('staff', account.email, password));
    expect(Object.keys(login).sort()).toEqual(['challengeToken', 'expiresAt', 'kind']);
    await expect(f.auth.authenticate('staff', login.challengeToken)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(
      f.auth.completeChallenge(login.challengeToken, { kind: 'totp', value: otp(pending.secret) }),
    ).rejects.toMatchObject({ statusCode: 401 });
    f.time.now += 30_000;
    const session = await f.auth.completeChallenge(login.challengeToken, {
      kind: 'totp',
      value: otp(pending.secret),
    });
    expect((await f.session(session.sessionId)).mfaVerified).toBe(true);
    expect(await f.auth.authenticate('staff', session.accessToken)).toMatchObject({ role });
    await expect(
      f.auth.completeChallenge(login.challengeToken, { kind: 'totp', value: otp(pending.secret) }),
    ).rejects.toMatchObject({ statusCode: 401 });
  },
);

it('rejects expired enrollment and expired challenge without activating an identity', async () => {
  const account = await f.legacy({ realm: 'staff', hash });
  const old = requireSession(await f.auth.login('staff', account.email, password));
  const pending = await f.auth.beginEnrollment(old.accessToken, password);
  f.time.now += 600_001;
  await expect(
    f.auth.confirmEnrollment(account, pending.enrollmentToken, otp(pending.secret)),
  ).rejects.toMatchObject({ statusCode: 401 });
  const { account: enrolled, recoveryCodes } = await enroll();
  const challenge = requireChallenge(await f.auth.login('staff', enrolled.email, password));
  f.time.now += 300_001;
  await expect(
    f.auth.completeChallenge(challenge.challengeToken, { kind: 'recovery', value: recoveryCodes[0] }),
  ).rejects.toMatchObject({ statusCode: 401 });
  const newChallenge = requireChallenge(await f.auth.login('staff', enrolled.email, password));
  expect(
    (
      await f.auth.completeChallenge(newChallenge.challengeToken, {
        kind: 'recovery',
        value: recoveryCodes[0],
      })
    ).kind,
  ).toBe('session');
});

it('consumes one recovery credential once across independent challenges and devices', async () => {
  const { account, recoveryCodes } = await enroll();
  const challenges = await Promise.all(
    [1, 2].map(async () => requireChallenge(await f.auth.login('staff', account.email, password))),
  );
  const outcomes = await Promise.allSettled(
    challenges.map((challenge) =>
      f.auth.completeChallenge(challenge.challengeToken, { kind: 'recovery', value: recoveryCodes[0] }),
    ),
  );
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  const [factor] = await f.db
    .select()
    .from(f.tables.factors)
    .where(eq(f.tables.factors.accountId, account.id));
  const codes = await f.db
    .select()
    .from(f.tables.recoveryCodes)
    .where(eq(f.tables.recoveryCodes.factorId, factor.id));
  expect(codes.filter((code) => code.usedAt)).toHaveLength(1);
  const records = await f.db.select().from(f.tables.audit).where(eq(f.tables.audit.subjectId, account.id));
  expect(records.filter((record) => record.event === 'mfa.recovery_used')).toHaveLength(1);
});

it('applies an account-wide factor limit across challenges without consuming a valid backup code', async () => {
  const { account, recoveryCodes } = await enroll();
  const tokens = await Promise.all(
    [1, 2].map(async () => requireChallenge(await f.auth.login('staff', account.email, password))),
  );
  for (let i = 0; i < 8; i++) {
    await expect(
      f.auth.completeChallenge(tokens[i % 2].challengeToken, { kind: 'recovery', value: 'invalid' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  }
  expect((await f.repository.read.findAccount(account))?.mfaFailures).toBe(8);
  await expect(f.auth.login('staff', account.email, password)).rejects.toMatchObject({ statusCode: 401 });
  await expect(
    f.auth.completeChallenge(tokens[0].challengeToken, { kind: 'recovery', value: recoveryCodes[0] }),
  ).rejects.toMatchObject({ statusCode: 401 });
  f.time.now += 901_000;
  const reset = requireChallenge(await f.auth.login('staff', account.email, password));
  await f.auth.completeChallenge(reset.challengeToken, { kind: 'recovery', value: recoveryCodes[0] });
  expect((await f.repository.read.findAccount(account))?.mfaFailures).toBe(0);
});

it('prevents customer enrollment and enforces the trusted superadmin reset boundary', async () => {
  const target = await enroll();
  const supervisor = await enroll('superadmin');
  const admin = await enroll();
  const operatorChallenge = requireChallenge(await f.auth.login('staff', supervisor.account.email, password));
  const adminChallenge = requireChallenge(await f.auth.login('staff', admin.account.email, password));
  f.time.now += 30_000;
  const operator = await f.auth.completeChallenge(operatorChallenge.challengeToken, {
    kind: 'totp',
    value: otp(supervisor.pending.secret),
  });
  const ordinary = await f.auth.completeChallenge(adminChallenge.challengeToken, {
    kind: 'totp',
    value: otp(admin.pending.secret),
  });
  const customer = await f.legacy({ hash });
  const customerSession = requireSession(await f.auth.login('customer', customer.email, password));
  await expect(f.auth.beginEnrollment(customerSession.accessToken, password)).rejects.toMatchObject({
    statusCode: 401,
  });
  await expect(f.auth.resetEnrollment(ordinary.accessToken, password, target.account)).rejects.toMatchObject({
    statusCode: 401,
  });
  const stale = requireChallenge(await f.auth.login('staff', target.account.email, password));
  const resets = await Promise.allSettled([
    f.auth.resetEnrollment(operator.accessToken, password, target.account),
    f.auth.resetEnrollment(operator.accessToken, password, target.account),
  ]);
  expect(resets.filter((reset) => reset.status === 'fulfilled')).toHaveLength(1);
  const approved = resets.find((reset) => reset.status === 'fulfilled');
  if (!approved) throw new Error('Expected one replacement enrollment');
  const replacement = approved.value;
  await expect(f.auth.login('staff', target.account.email, password)).rejects.toMatchObject({
    statusCode: 401,
  });
  await expect(
    f.auth.completeChallenge(stale.challengeToken, { kind: 'recovery', value: target.recoveryCodes[0] }),
  ).rejects.toMatchObject({ statusCode: 401 });
  const confirmed = await f.auth.confirmEnrollment(
    target.account,
    replacement.enrollmentToken,
    otp(replacement.secret),
  );
  expect(confirmed.recoveryCodes.length).toBe(8);
  const events = await f.db
    .select()
    .from(f.tables.audit)
    .where(eq(f.tables.audit.subjectId, target.account.id));
  const resetEvents = events.filter((event) => event.event === 'mfa.reset');
  expect(resetEvents).toHaveLength(1);
  expect(resetEvents[0]).toMatchObject({
    actorKind: 'staff',
    actorId: supervisor.account.id,
  });
});

it('rejects duplicate enrollment confirmation and deactivation invalidates outstanding challenges', async () => {
  const { account, pending, recoveryCodes } = await enroll();
  await expect(
    f.auth.confirmEnrollment(account, pending.enrollmentToken, otp(pending.secret)),
  ).rejects.toMatchObject({ statusCode: 401 });
  const challenge = requireChallenge(await f.auth.login('staff', account.email, password));
  await f.auth.setActive(account, false);
  await f.auth.setActive(account, true);
  await expect(
    f.auth.completeChallenge(challenge.challengeToken, { kind: 'recovery', value: recoveryCodes[0] }),
  ).rejects.toMatchObject({ statusCode: 401 });
  const fresh = requireChallenge(await f.auth.login('staff', account.email, password));
  expect(
    (await f.auth.completeChallenge(fresh.challengeToken, { kind: 'recovery', value: recoveryCodes[0] }))
      .kind,
  ).toBe('session');
});

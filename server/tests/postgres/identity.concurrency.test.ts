import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createIdentityFixture, requireSession, type IdentityFixture } from './identityFixture.js';
import type { IdentityRepository } from '../../src/db/postgres/identity/repository.js';

let f: IdentityFixture;
let hash: string;
const password = randomBytes(18).toString('hex');
beforeAll(async () => {
  f = await createIdentityFixture();
  hash = await bcrypt.hash(password, 4);
});
afterAll(async () => f?.dispose());

function gate() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

// Pause the first transaction after it holds the account lock. Observe the second
// connection waiting in PostgreSQL, then allow the first transaction to commit.
async function inLockOrder<T, U>(
  first: (service: IdentityFixture['auth']) => Promise<T>,
  second: (service: IdentityFixture['auth']) => Promise<U>,
) {
  const acquired = gate();
  const release = gate();
  let waiting: Promise<U> | undefined;
  const paused: IdentityRepository = {
    read: f.repository.read,
    transaction: (work) =>
      f.repository.transaction((tx) =>
        work({
          ...tx,
          async findAccount(key, lock) {
            const row = await tx.findAccount(key, lock);
            if (lock) {
              acquired.release();
              await release.ready;
            }
            return row;
          },
        }),
      ),
  };
  const started = first(f.service(paused));
  void started.catch(() => acquired.release());
  try {
    await Promise.race([acquired.ready, started]);
    waiting = second(f.auth);
    void waiting.catch(() => undefined);
    const deadline = Date.now() + 2500; // Below the local fixture's database lock timeout.
    let observed = false;
    while (Date.now() < deadline) {
      const { rows } = await f.pool.query<{ waiting: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query LIKE $1 AND cardinality(pg_blocking_pids(pid)) > 0) AS waiting',
        ['%select%' + f.schema + '%for update'],
      );
      if (rows[0].waiting) {
        observed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(observed).toBe(true);
  } finally {
    release.release();
    await Promise.allSettled([started, waiting]);
  }
  const [a, b] = await Promise.allSettled([started, waiting!]);
  return [a, b] as const;
}

it.each([true, false])(
  'serializes refresh and deactivation (rotation locks first = %s)',
  async (rotationFirst) => {
    const account = await f.legacy({ hash });
    const session = requireSession(await f.auth.login('customer', account.email, password));
    const rotate = (auth: IdentityFixture['auth']) => auth.refresh('customer', session.refreshToken);
    const deactivate = (auth: IdentityFixture['auth']) => auth.setActive(account, false);
    const results = rotationFirst
      ? await inLockOrder(rotate, deactivate)
      : await inLockOrder(deactivate, rotate);
    const rotated = results[rotationFirst ? 0 : 1];
    expect(results[rotationFirst ? 1 : 0]).toEqual({ status: 'fulfilled', value: true });
    expect(rotated.status).toBe(rotationFirst ? 'fulfilled' : 'rejected');
    expect((await f.session(session.sessionId)).revokedAt).not.toBeNull();
    expect((await f.repository.read.findAccount(account))?.generation).toBe(1);
    await f.auth.setActive(account, true);
    const result =
      rotated.status === 'fulfilled' && typeof rotated.value !== 'boolean' ? rotated.value : session;
    await expect(f.auth.authenticate('customer', result.accessToken)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(f.auth.refresh('customer', result.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  },
);

it.each([true, false])(
  'serializes refresh and single-session logout (rotation locks first = %s)',
  async (rotationFirst) => {
    const account = await f.legacy({ hash, realm: 'staff' });
    const session = requireSession(await f.auth.login('staff', account.email, password));
    const secondDevice = requireSession(await f.auth.login('staff', account.email, password));
    const rotate = (auth: IdentityFixture['auth']) => auth.refresh('staff', session.refreshToken);
    const logout = (auth: IdentityFixture['auth']) =>
      auth.logout('staff', session.refreshToken, session.sessionId);
    const results = rotationFirst ? await inLockOrder(rotate, logout) : await inLockOrder(logout, rotate);
    const rotated = results[rotationFirst ? 0 : 1];
    expect(results[rotationFirst ? 1 : 0]).toEqual({ status: 'fulfilled', value: true });
    expect(rotated.status).toBe(rotationFirst ? 'fulfilled' : 'rejected');
    expect((await f.session(session.sessionId)).revokedAt).not.toBeNull();
    expect((await f.session(secondDevice.sessionId)).revokedAt).toBeNull();
    const result =
      rotated.status === 'fulfilled' && typeof rotated.value !== 'boolean' ? rotated.value : session;
    await expect(f.auth.refresh('staff', result.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    expect(await f.auth.authenticate('staff', secondDevice.accessToken)).toEqual(secondDevice.user);
  },
);

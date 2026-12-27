import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCampaign5Fixture, day, inputFor, nonce, receipt, type Campaign5Fixture } from './campaign5Fixture.js';

let f: Campaign5Fixture;
beforeAll(async () => { f = await createCampaign5Fixture(); });
afterAll(() => f?.cleanup());

async function race<T, U>(id: string, first: () => Promise<T>, second: () => Promise<U>) {
  const lock = await f.pool.connect();
  let a: Promise<T> | undefined;
  let b: Promise<U> | undefined;
  const table = `"${f.campaignNs}"."campaigns"`;
  async function observe(count: number) {
    const until = Date.now() + 1800;
    do {
      const { rows } = await f.pool.query<{ n: number }>(`select count(*)::int n from pg_stat_activity
        where datname=current_database() and query ilike $1 and cardinality(pg_blocking_pids(pid))>0`, [`%from ${table}%for update%`]);
      if (rows[0].n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    } while (Date.now() < until);
    throw new Error(`Expected ${count} independent campaign lock waiter(s)`);
  }
  try {
    await lock.query('BEGIN');
    await lock.query(`SELECT 1 FROM ${table} WHERE id=$1 FOR UPDATE`, [id]);
    a = first(); void a.catch(() => undefined);
    await observe(1);
    b = second(); void b.catch(() => undefined);
    await observe(2);
    await lock.query('COMMIT');
    return await Promise.allSettled([a,b] as const);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
    await Promise.allSettled([a,b]);
  }
}

it('admits one booking for the final slot and both simultaneous bookings for different slots', async () => {
  const c = await f.campaign('last-slot', { maxSlotsPerDay: 1 });
  const before = await f.count();
  const one = await race(c.id, () => f.appointments.register(c.slug, inputFor('First public', 1)),
    () => f.appointments.walkIn(f.staff, c.slug, inputFor('Competing walk-in', 1)));
  expect(one[0].status).toBe('fulfilled');
  expect(one[1]).toMatchObject({ reason: { errorCode: 'SLOT_TAKEN' } });
  expect((await f.count()).bookings - before.bookings).toBe(1);
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(0);
  const other = await f.campaign('different-slots');
  const both = await race(other.id, () => f.appointments.register(other.slug, inputFor('First slot', 1)),
    () => f.appointments.register(other.slug, inputFor('Second slot', 2)));
  expect(both.map(({ status }) => status)).toEqual(['fulfilled','fulfilled']);
  expect((await f.schedule.availability(other.slug, day)).remaining).toBe(1);
});

it('replays two simultaneous matching public submissions and rejects a duplicate payment on a different slot', async () => {
  const c = await f.campaign('duplicate-request');
  const token = nonce();
  const raw = inputFor('Simultaneous replay', 1);
  const before = await f.count();
  const [a, b] = await race(c.id, () => f.appointments.register(c.slug, raw, token), () => f.appointments.register(c.slug, raw, token));
  expect(a.status).toBe('fulfilled');
  expect(b).toEqual(a);
  await expect(f.appointments.register(c.slug, { ...raw, slotNumber: 2, petName: 'Different pet' }, nonce())).rejects.toMatchObject({ errorCode: 'DUPLICATE_PAYMENT_REFERENCE' });
  const after = await f.count();
  for (const field of ['bookings', 'claims', 'slots', 'history', 'intents', 'requests'] as const) expect(after[field] - before[field]).toBe(1);
});

it.each(['block', 'close', 'reduce', 'reschedule'] as const)('serializes registration against %s in both lock orderings', async (operation) => {
  for (const first of ['book', 'change']) {
    const c = await f.campaign(`${operation}-${first}`);
    const book = () => f.appointments.register(c.slug, inputFor('Race appointment', 3));
    const change = async () => {
      if (operation === 'block') await f.schedule.block(f.staff, c.slug, { date: day, slotNumber: 3, reason: 'Private fixture reason' });
      else if (operation === 'close') await f.schedule.dayStatus(f.staff, c.slug, { date: day, status: 'closed' });
      else if (operation === 'reduce') await f.schedule.configure(f.staff, c.slug, { maxSlotsPerDay: 2 });
      else await f.schedule.configure(f.staff, c.slug, { dailyStartTime: '11:00' });
    };
    const result = first === 'book' ? await race(c.id, book, change) : await race(c.id, change, book);
    expect(result[0].status).toBe('fulfilled');
    const bothAllowed = operation === 'close' && first === 'book' || operation === 'reschedule' && first === 'change';
    expect(result[1].status).toBe(bothAllowed ? 'fulfilled' : 'rejected');
    const view = await f.schedule.availability(c.slug, day);
    expect(JSON.stringify(view)).not.toContain('Private fixture reason');
    expect(view.slots.filter(({ status }) => status === 'booked')).toHaveLength(first === 'book' || operation === 'reschedule' ? 1 : 0);
  }
});

it.each(['new-booking', 'block'] as const)('serializes reopening against %s in either ordering', async (operation) => {
  for (const first of ['reopen', 'change']) {
    const c = await f.campaign(`reopen-${operation}-${first}`);
    const { id } = receipt(await f.appointments.register(c.slug, inputFor('Old booking', 1)));
    await f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Cancelled' });
    const reopen = () => f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Pending' });
    const change = async () => operation === 'block' ? f.schedule.block(f.staff, c.slug, { date: day, slotNumber: 1 })
      : f.appointments.register(c.slug, inputFor('New booking', 1));
    const [a,b] = first === 'reopen' ? await race(c.id, reopen, change) : await race(c.id, change, reopen);
    expect([a.status,b.status]).toEqual(['fulfilled','rejected']);
    expect((await f.reads.detail(f.staff, c.slug, id)).bookingStatus).toBe(first === 'reopen' ? 'Pending' : 'Cancelled');
    expect((await f.schedule.availability(c.slug, day)).remaining).toBe(2);
  }
});

it.each(['verify','reject'] as const)('records one decision in a verification versus rejection race with %s first', async (winner) => {
  const c = await f.campaign(`payment-race-${winner}`);
  const { id } = receipt(await f.appointments.register(c.slug, inputFor('Payment contender', 1)));
  const before = await f.count();
  const verify = () => f.appointments.verify(f.staff, c.slug, id);
  const reject = () => f.appointments.reject(f.staff, c.slug, id, { reason: 'Fixture' });
  const [a,b] = await race(c.id, winner === 'verify' ? verify : reject, winner === 'verify' ? reject : verify);
  expect([a.status,b.status]).toEqual(['fulfilled','rejected']);
  expect((await f.reads.detail(f.staff, c.slug, id)).paymentStatus).toBe(winner === 'verify' ? 'Verified' : 'Rejected');
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(winner === 'verify' ? 2 : 3);
  const after = await f.count();
  for (const field of ['decisions','history','intents'] as const) expect(after[field] - before[field]).toBe(1);
});

it('rejects a stale placement limit when two staff sessions race', async () => {
  const c = await f.campaign('capacity-revision');
  const [a,b] = await race(c.id, () => f.schedule.dayCapacity(f.staff, c.slug, { date: day, capacity: 2 }, c.revision),
    () => f.schedule.dayCapacity(f.staff, c.slug, { date: day, capacity: 1 }, c.revision));
  expect([a.status,b.status]).toEqual(['fulfilled','rejected']);
  expect((await f.schedule.availability(c.slug, day)).total).toBe(2);
});

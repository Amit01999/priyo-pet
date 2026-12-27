import { afterAll, beforeAll, expect, it } from 'vitest';
import { createFixture, race } from './fixture.js';
import { runPostgresTransaction } from '../../src/db/postgres/transaction.js';

let fixture: Awaited<ReturnType<typeof createFixture>>;
let schema: string;
beforeAll(async () => {
  fixture = await createFixture();
  schema = fixture.schema;
  await fixture.pool.query(`
    CREATE TABLE ${schema}.doctor_day (
      doctor integer NOT NULL, business_date date NOT NULL, enabled boolean NOT NULL DEFAULT true,
      PRIMARY KEY (doctor,business_date)
    );
    CREATE TABLE ${schema}.booking (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      doctor integer NOT NULL, business_date date NOT NULL, period tstzrange NOT NULL,
      canceled_at timestamptz,
      FOREIGN KEY (doctor,business_date) REFERENCES ${schema}.doctor_day,
      CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
      CHECK ((lower(period) AT TIME ZONE 'Asia/Dhaka')::date = business_date
         AND ((upper(period) - interval '1 microsecond') AT TIME ZONE 'Asia/Dhaka')::date = business_date),
      EXCLUDE USING gist (doctor WITH =, period WITH &&) WHERE (canceled_at IS NULL)
    );
    INSERT INTO ${schema}.doctor_day (doctor,business_date)
      VALUES (1,'2026-03-07'),(2,'2026-03-07'),(1,'2026-03-08'),(3,'2026-03-07');
  `);
});
afterAll(async () => { await fixture?.dispose(); });

const at = (time: string, day = '2026-03-07') => `${day}T${time}:00+06:00`;

async function book(
  doctor: number, start: string, end: string,
  hooks: { arrived?: (pid: number) => Promise<void>; move?: string } = {},
) {
  return runPostgresTransaction(fixture.pool, async ({ client }) => {
    if (hooks.arrived) await hooks.arrived((await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    const { rows } = await client.query(`
      SELECT enabled FROM ${schema}.doctor_day
      WHERE doctor=$1 AND business_date=($2::timestamptz AT TIME ZONE 'Asia/Dhaka')::date
      FOR UPDATE
    `, [doctor, start]);
    if (!rows[0]?.enabled) throw new Error('Doctor schedule is unavailable.');
    const result = hooks.move
      ? await client.query(`
          UPDATE ${schema}.booking SET period=tstzrange($2,$3,'[)')
          WHERE doctor=$1 AND id=$4 AND canceled_at IS NULL
            AND business_date=($2::timestamptz AT TIME ZONE 'Asia/Dhaka')::date RETURNING id
        `, [doctor, start, end, hooks.move])
      : await client.query(`
          INSERT INTO ${schema}.booking (doctor,business_date,period)
          VALUES ($1,($2::timestamptz AT TIME ZONE 'Asia/Dhaka')::date,tstzrange($2,$3,'[)')) RETURNING id
        `, [doctor, start, end]);
    if (result.rowCount !== 1) throw new Error('No active same-day appointment to move.');
    return result.rows[0].id as string;
  });
}

it('commits exactly one conflicting booking with two separate backend connections', async () => {
  let release!: () => void;
  const entered = new Promise<void>((resolve) => { release = resolve; });
  const pids = new Set<number>();
  const result = await race(fixture.pool, () => book(1, at('09:00'), at('09:30'), {
    async arrived(pid) {
      pids.add(pid);
      if (pids.size === 2) release();
      await entered;
    },
  }));
  expect(pids.size).toBe(2);
  expect(result.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
  expect(result).toContainEqual(expect.objectContaining({ status: 'rejected', reason: expect.objectContaining({ code: '23P01' }) }));
  expect((await fixture.pool.query(`SELECT count(*) FROM ${schema}.booking WHERE doctor=1`)).rows[0].count).toBe('1');
});

it('denies overlap and accepts an adjacent interval and another doctor', async () => {
  await expect(book(1, at('09:15'), at('09:40'))).rejects.toMatchObject({ code: '23P01' });
  await expect(book(1, at('09:30'), at('10:00'))).resolves.toMatch(/^[0-9]+$/);
  await expect(book(2, at('09:00'), at('09:30'))).resolves.toMatch(/^[0-9]+$/);
});

it('preserves the original slot on reschedule conflict and frees only a cancelled slot', async () => {
  const moved = await book(1, at('11:00'), at('11:30'));
  await expect(book(1, at('09:45'), at('10:15'), { move: moved })).rejects.toMatchObject({ code: '23P01' });
  const { rows } = await fixture.pool.query(`
    SELECT (lower(period) AT TIME ZONE 'Asia/Dhaka')::time::text AS start FROM ${schema}.booking WHERE id=$1
  `, [moved]);
  expect(rows[0].start).toBe('11:00:00');
  await runPostgresTransaction(fixture.pool, async ({ client }) => {
    await client.query(`SELECT doctor FROM ${schema}.doctor_day WHERE doctor=1 AND business_date='2026-03-07' FOR UPDATE`);
    await client.query(`UPDATE ${schema}.booking SET canceled_at=now() WHERE id=$1`, [moved]);
  });
  expect(await book(1, at('11:00'), at('11:30'))).not.toBe(moved);
});

it('serializes a concurrent schedule change against a booking', async () => {
  let finishDisable!: () => void;
  let signalLocked!: () => void;
  const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
  const startBooking = new Promise<void>((resolve) => { finishDisable = resolve; });
  const disable = runPostgresTransaction(fixture.pool, async ({ client }) => {
    await client.query(`UPDATE ${schema}.doctor_day SET enabled=false WHERE doctor=3 AND business_date='2026-03-07'`);
    signalLocked();
    await startBooking;
  });
  await locked;
  const attempt = book(3, at('10:00'), at('10:30'), {
    async arrived() { finishDisable(); },
  });
  await expect(attempt).rejects.toThrow('schedule is unavailable');
  await disable;
  expect((await fixture.pool.query(`SELECT count(*) FROM ${schema}.booking WHERE doctor=3`)).rows[0].count).toBe('0');
});

it('accepts midnight adjacency in Dhaka and rejects a cross-day appointment', async () => {
  const late = at('23:30');
  const midnight = at('00:00', '2026-03-08');
  const following = at('00:15', '2026-03-08');
  await expect(book(1, late, following)).rejects.toMatchObject({ code: '23514' });
  await book(1, late, midnight);
  await book(1, midnight, following);
  const { rows } = await fixture.pool.query(`
    SELECT business_date::text AS day FROM ${schema}.booking
     WHERE doctor=1 AND lower(period)>=$1 ORDER BY lower(period)
  `, [late]);
  expect(rows.map((row) => row.day)).toEqual(['2026-03-07', '2026-03-08']);
});

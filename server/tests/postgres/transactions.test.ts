import { afterAll, beforeAll, expect, it } from 'vitest';
import { createFixture, race } from './fixture.js';
import { runPostgresTransaction } from '../../src/db/postgres/transaction.js';

let fixture: Awaited<ReturnType<typeof createFixture>>;
let schema: string;
beforeAll(async () => {
  fixture = await createFixture();
  schema = fixture.schema;
  await fixture.pool.query(`
    CREATE TABLE ${schema}.stock (
      sku text PRIMARY KEY, available bigint NOT NULL CHECK (available >= 0), revision integer NOT NULL DEFAULT 0
    );
    CREATE TABLE ${schema}.checkout (
      customer text NOT NULL, request_key text NOT NULL, fingerprint text NOT NULL,
      sku text REFERENCES ${schema}.stock(sku), canceled_at timestamptz,
      PRIMARY KEY (customer, request_key)
    );
    CREATE UNIQUE INDEX one_open_cart_line ON ${schema}.checkout (customer, sku)
      WHERE canceled_at IS NULL AND sku IS NOT NULL;
    CREATE TABLE ${schema}.movement (
      movement_key text PRIMARY KEY, sku text NOT NULL REFERENCES ${schema}.stock(sku),
      base_units bigint NOT NULL CHECK (base_units > 0)
    );
    INSERT INTO ${schema}.stock (sku, available) VALUES ('last',1),('credit',0),('rollback',4),('versioned',1);
  `);
});
afterAll(async () => { await fixture?.dispose(); });

class IdempotencyConflict extends Error {}

it('commits and rejects stale optimistic revisions', async () => {
  const { pool } = fixture;
  await runPostgresTransaction(pool, async ({ client, db }) => {
    expect(db).toHaveProperty('$client', client);
    expect((await client.query(`
      UPDATE ${schema}.stock SET revision=revision+1 WHERE sku='versioned' AND revision=0
    `)).rowCount).toBe(1);
  });
  expect((await pool.query(`
    UPDATE ${schema}.stock SET revision=revision+1 WHERE sku='versioned' AND revision=0
  `)).rowCount).toBe(0);
  expect((await pool.query(`SELECT revision FROM ${schema}.stock WHERE sku='versioned'`)).rows[0].revision).toBe(1);
});

it('enforces foreign keys, quantity checks, primary and partial uniqueness', async () => {
  const { pool } = fixture;
  await expect(pool.query(`INSERT INTO ${schema}.movement VALUES ('invalid','missing',1)`)).rejects.toMatchObject({ code: '23503' });
  await expect(pool.query(`UPDATE ${schema}.stock SET available=-1 WHERE sku='versioned'`)).rejects.toMatchObject({ code: '23514' });
  await pool.query(`INSERT INTO ${schema}.checkout VALUES ('unique','one','same','versioned',NULL)`);
  await expect(pool.query(`INSERT INTO ${schema}.checkout VALUES ('unique','one','same',NULL,NULL)`)).rejects.toMatchObject({ code: '23505' });
  await expect(pool.query(`INSERT INTO ${schema}.checkout VALUES ('unique','two','same','versioned',NULL)`)).rejects.toMatchObject({ code: '23505' });
  await pool.query(`UPDATE ${schema}.checkout SET canceled_at=now() WHERE customer='unique'`);
  await pool.query(`INSERT INTO ${schema}.checkout VALUES ('unique','two','same','versioned',NULL)`);
});

it('commits one last-unit reservation on separate connections', async () => {
  const { pool } = fixture;
  const pids = new Set<number>();
  let entered = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  const results = await race(pool, (i) => runPostgresTransaction(pool, async ({ client }) => {
    pids.add((await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    if (++entered === 2) release();
    await ready;
    const changed = await client.query(`
      UPDATE ${schema}.stock SET available=available-1 WHERE sku='last' AND available>=1
    `);
    if (changed.rowCount) {
      await client.query(`INSERT INTO ${schema}.checkout VALUES ($1,'reserve','fixture','last',NULL)`, [`buyer-${i}`]);
    }
    return changed.rowCount;
  }));
  expect(pids.size).toBe(2);
  expect(results).toContainEqual({ status: 'fulfilled', value: 1 });
  expect(results).toContainEqual({ status: 'fulfilled', value: 0 });
  expect((await pool.query(`SELECT available FROM ${schema}.stock WHERE sku='last'`)).rows[0].available).toBe('0');
  expect((await pool.query(`SELECT count(*) FROM ${schema}.checkout WHERE sku='last'`)).rows[0].count).toBe('1');
});

it('commits one matching checkout key and rejects conflicting reuse', async () => {
  const { pool } = fixture;
  const checkout = (hash: string) => runPostgresTransaction(pool, async ({ client }) => {
    const inserted = await client.query(`
      INSERT INTO ${schema}.checkout VALUES ('idempotent','same',$1,NULL,NULL)
      ON CONFLICT (customer,request_key) DO NOTHING
    `, [hash]);
    if (inserted.rowCount) return 'created';
    const current = await client.query(`
      SELECT fingerprint FROM ${schema}.checkout WHERE customer='idempotent' AND request_key='same'
    `);
    if (current.rows[0].fingerprint !== hash) throw new IdempotencyConflict();
    return 'replayed';
  });
  const results = await race(pool, () => checkout('fixture-a'));
  expect(results).toContainEqual({ status: 'fulfilled', value: 'created' });
  expect(results).toContainEqual({ status: 'fulfilled', value: 'replayed' });
  await expect(checkout('fixture-b')).rejects.toBeInstanceOf(IdempotencyConflict);
  expect((await pool.query(`SELECT count(*) FROM ${schema}.checkout WHERE customer='idempotent'`)).rows[0].count).toBe('1');
});

it('applies a replayed stock recovery credit only once', async () => {
  const { pool } = fixture;
  const recover = () => runPostgresTransaction(pool, async ({ client }) => {
    await client.query(`
      WITH credited AS (
        INSERT INTO ${schema}.movement VALUES ('return-fixture','credit',2)
        ON CONFLICT (movement_key) DO NOTHING RETURNING sku, base_units
      )
      UPDATE ${schema}.stock s SET available=s.available+c.base_units FROM credited c WHERE s.sku=c.sku
    `);
  });
  expect((await race(pool, recover)).every((item) => item.status === 'fulfilled')).toBe(true);
  await recover();
  expect((await pool.query(`SELECT available FROM ${schema}.stock WHERE sku='credit'`)).rows[0].available).toBe('2');
  expect((await pool.query(`SELECT count(*) FROM ${schema}.movement WHERE sku='credit'`)).rows[0].count).toBe('1');
});

it('rolls back stock and journal when order completion fails', async () => {
  const { pool } = fixture;
  await expect(runPostgresTransaction(pool, async ({ client }) => {
    await client.query(`UPDATE ${schema}.stock SET available=available-1 WHERE sku='rollback'`);
    await client.query(`INSERT INTO ${schema}.movement VALUES ('rollback-fixture','rollback',1)`);
    await client.query(`INSERT INTO ${schema}.checkout VALUES ('rollback','order','test','missing-stock',NULL)`);
  })).rejects.toMatchObject({ code: '23503' });
  expect((await pool.query(`SELECT available FROM ${schema}.stock WHERE sku='rollback'`)).rows[0].available).toBe('4');
  expect((await pool.query(`SELECT count(*) FROM ${schema}.movement WHERE sku='rollback'`)).rows[0].count).toBe('0');
  expect((await pool.query(`SELECT count(*) FROM ${schema}.checkout WHERE customer='rollback'`)).rows[0].count).toBe('0');
});

it('keeps BDT amount, partial payments and quantities exact as PostgreSQL numerics', async () => {
  const { rows } = await fixture.pool.query(`
    SELECT (0.10::numeric(14,2) + 0.20::numeric(14,2)) AS simple,
      (150.25::numeric(14,2)*3 - 100.10::numeric(14,2) - 19.65::numeric(14,2)) AS due,
      (9007199254740993::bigint + 1) AS quantity
  `);
  expect(rows[0]).toEqual({ simple: '0.30', due: '331.00', quantity: '9007199254740994' });
});

it('conserves individual units during box/strip sales and a returned unit', async () => {
  const { rows } = await fixture.pool.query(`
    WITH factors AS (SELECT 20::bigint AS box, 5::bigint AS strip),
      movements AS (SELECT 2*box AS purchase, 3*strip+2 AS sale, 1::bigint AS returned FROM factors)
    SELECT purchase, sale, returned, purchase-sale+returned AS remaining FROM movements
  `);
  expect(rows[0]).toEqual({ purchase: '40', sale: '17', returned: '1', remaining: '24' });
});

it('round-trips Bengali text, date-only data and Dhaka midnight', async () => {
  const value = 'প্রিয় পেট · স্বাস্থ্য পরীক্ষা';
  await fixture.pool.query(`CREATE TABLE ${schema}.locale_probe (body text, business_date date)`);
  await fixture.pool.query(`INSERT INTO ${schema}.locale_probe VALUES ($1,'2026-03-07')`, [value]);
  const { rows } = await fixture.pool.query(`
    SELECT body, business_date::text AS day,
      ('2026-03-07 17:59:59+00'::timestamptz AT TIME ZONE 'Asia/Dhaka')::date::text AS before_midnight,
      ('2026-03-07 18:00:00+00'::timestamptz AT TIME ZONE 'Asia/Dhaka')::date::text AS at_midnight
    FROM ${schema}.locale_probe
  `);
  expect(rows[0]).toEqual({ body: value, day: '2026-03-07', before_midnight: '2026-03-07', at_midnight: '2026-03-08' });
});

it('discards an interrupted connection and does not commit its pending writes', async () => {
  const { pool } = fixture;
  await expect(runPostgresTransaction(pool, async ({ client }) => {
    await client.query(`UPDATE ${schema}.stock SET available=9 WHERE sku='rollback'`);
    const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
    const ended = await pool.query('SELECT pg_terminate_backend($1) AS ended', [rows[0].pid]);
    expect(ended.rows[0].ended).toBe(true);
    await client.query('SELECT 1');
  })).rejects.toThrow();
  expect((await pool.query(`SELECT available FROM ${schema}.stock WHERE sku='rollback'`)).rows[0].available).toBe('4');
});

import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCommerceFixture, type CommerceFixture } from './commerceFixture.js';

let f: CommerceFixture;
beforeAll(async () => {
  f = await createCommerceFixture();
});
afterAll(async () => f?.dispose());

it('finds mixed-language literal terms and indexes selective substring queries in a 6,000-product fixture', async () => {
  const table = '"' + f.namespace + '"."products"';
  await f.pool.query(
    'INSERT INTO ' +
      table +
      ' (public_id,name,slug,description) ' +
      "SELECT lpad(to_hex(n),24,'0'), CASE WHEN n % 1000 = 0 THEN $1 ELSE $2 END || n, 'fixture-' || n, $3 " +
      'FROM generate_series(1,6000) n',
    ['নীল [Pet] bowl ', 'Fixture item ', 'Synthetic local catalogue'],
  );
  // Flush GIN's bulk-load pending list and gather statistics before measuring a steady-state read.
  await f.pool.query('VACUUM ANALYZE ' + table);
  const start = performance.now();
  const query = await f.catalogue.list({ search: '[pet] নীল', page: 2, limit: 3, sort: 'name' });
  const wallMs = Math.round(performance.now() - start);
  expect(query).toMatchObject({ total: 6, totalPages: 2, page: 2 });
  expect(query.data.length).toBe(3);
  const { rows } = await f.pool.query(
    'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT public_id FROM ' + table + ' WHERE name ILIKE $1',
    ['%[Pet]%'],
  );
  const plan = rows[0]['QUERY PLAN'][0];
  expect(JSON.stringify(plan.Plan)).toContain('commerce_product_name_trgm_idx');
  expect(plan.Plan['Actual Rows']).toBe(6);
  console.info('Catalogue synthetic search', {
    products: 6000,
    filtered: 6,
    completeReadMs: wallMs,
    singlePredicateExecutionMs: plan['Execution Time'],
    plan: plan.Plan['Node Type'],
  });
});

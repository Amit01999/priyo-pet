import { performance } from 'node:perf_hooks';
import { arch, cpus, platform, totalmem } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createFixture } from './fixture.js';

let fixture: Awaited<ReturnType<typeof createFixture>>;
let schema: string;
const clients = 12000;
const pets = 18000;
const normalizePhone = (text: string) => text.replace(/[০-৯]/g, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)))
  .replace(/[\s()-]/g, '').replace(/^(?:\+880|00880|880)(1)/, '0$1');
const escapedLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

beforeAll(async () => {
  fixture = await createFixture();
  schema = fixture.schema;
  await fixture.pool.query(`
    CREATE TABLE ${schema}.client (
      id integer PRIMARY KEY, name text NOT NULL, phone_raw text, phone_normalized text
    );
    CREATE TABLE ${schema}.pet (
      id integer PRIMARY KEY, client_id integer REFERENCES ${schema}.client NOT NULL, name text NOT NULL
    );
    INSERT INTO ${schema}.client
    SELECT id,
      CASE id WHEN 1 THEN 'মায়া নদী' WHEN 2 THEN 'Maya Nodi' WHEN 3 THEN 'মায়া নদী Variant'
        WHEN 4 THEN 'Maya Nody' WHEN 5 THEN 'আবির Abir' WHEN 6 THEN 'অরুণাভ বিরল'
        ELSE (ARRAY['রহিম রানা','Tanvir Ahmed','নুসরাত Nusrat','Maya Sarker','মায়া রহমান','জাহিদ Zaid','Sarah Chowdhury'])[id % 7 + 1]
          || ' ' || id END,
      CASE id WHEN 1 THEN '০১৭০০-০০০০০১' WHEN 2 THEN '+880 1700 000001' WHEN 5 THEN '01700-000005'
        ELSE CASE WHEN id % 8 <> 0 THEN '01800' || lpad(id::text,6,'0') END END,
      CASE WHEN id IN (1,2) THEN '01700000001' WHEN id=5 THEN '01700000005'
        WHEN id % 8 <> 0 THEN '01800' || lpad(id::text,6,'0') END
    FROM generate_series(1,${clients}) AS id;
    INSERT INTO ${schema}.pet
    SELECT id, (id-1) % ${clients} + 1,
      CASE id WHEN 1 THEN 'মেঘ অরুণ' WHEN 2 THEN 'Nimbus Blue' WHEN 3 THEN 'মেঘ Megh'
        ELSE (ARRAY['মেঘ','Luna','ময়না Mina','Pepper','ঝিলিক','Oliver','স্নো Snow'])[id % 7 + 1] || ' ' || id END
    FROM generate_series(1,${pets}) AS id;
    CREATE INDEX client_name_trgm ON ${schema}.client USING gin (lower(name) gin_trgm_ops);
    CREATE INDEX client_name_prefix ON ${schema}.client (lower(name) text_pattern_ops);
    CREATE INDEX client_phone_exact_prefix ON ${schema}.client (phone_normalized text_pattern_ops);
    CREATE INDEX pet_name_trgm ON ${schema}.pet USING gin (lower(name) gin_trgm_ops);
    CREATE INDEX pet_name_prefix ON ${schema}.pet (lower(name) text_pattern_ops);
    ANALYZE ${schema}.client;
    ANALYZE ${schema}.pet;
  `);
});
afterAll(async () => { await fixture?.dispose(); });

it('normalizes equivalent local, international and Bengali-digit phone input', () => {
  expect(['০১৭০০-০০০০০১', '01700000001', '+880 1700 000001', '00880 1700 000001'].map(normalizePhone))
    .toEqual(Array(4).fill('01700000001'));
});

it('checks every search result against the exact fixture or an independent filter before timing', async () => {
  const { pool } = fixture;
  const client = (operator: '=' | 'LIKE') =>
    `SELECT id, name FROM ${schema}.client WHERE lower(name) ${operator} lower($1) ORDER BY id LIMIT $2 OFFSET $3`;
  const pet = (operator: '=' | 'LIKE') =>
    `SELECT p.id,p.name,c.id AS client_id FROM ${schema}.pet p JOIN ${schema}.client c ON c.id=p.client_id
     WHERE lower(p.name) ${operator} lower($1) ORDER BY p.id LIMIT $2 OFFSET $3`;
  const phone = (operator: '=' | 'LIKE') =>
    `SELECT id FROM ${schema}.client WHERE phone_normalized ${operator} $1 ORDER BY id LIMIT $2 OFFSET $3`;
  const clientFixtures = (await pool.query(`SELECT id,name,phone_normalized FROM ${schema}.client ORDER BY id`)).rows;
  const petFixtures = (await pool.query(`SELECT id,name,client_id FROM ${schema}.pet ORDER BY id`)).rows;
  expect(clientFixtures).toHaveLength(clients);
  expect(petFixtures).toHaveLength(pets);
  expect(clientFixtures.some((row) => row.phone_normalized === null)).toBe(true);

  const criteria = [
    ['Client exact Bengali', 'client', 'exact', 'মায়া নদী', 0],
    ['Client prefix English, page 3', 'client', 'prefix', 'Maya', 40],
    ['Client substring Bengali', 'client', 'contains', 'রহমান', 0],
    ['Client substring uncommon', 'client', 'contains', 'বিরল', 0],
    ['Client mixed Bengali and English', 'client', 'contains', 'আবির Abir', 0],
    ['Phone exact local', 'phone', 'exact', '01700-000001', 0],
    ['Phone exact international', 'phone', 'exact', '+880 (1700) 000001', 0],
    ['Phone exact Bengali, family duplicates', 'phone', 'exact', '০১৭০০০০০০০১', 0],
    ['Phone prefix, page 2', 'phone', 'prefix', '0180000', 20],
    ['Pet exact English', 'pet', 'exact', 'Nimbus Blue', 0],
    ['Pet prefix English', 'pet', 'prefix', 'Luna', 0],
    ['Pet substring Bengali, page 2', 'pet', 'contains', 'মেঘ', 20],
    ['Pet substring mixed', 'pet', 'contains', 'ময়না Mina', 0],
  ] as const;
  const evidence: {
    name: string; first: number; median: number; p95: number; max: number;
    serverMedian: number; serverP95: number; serverMax: number; plan: string;
  }[] = [];
  const sampleSize = 30;

  for (const [name, domain, predicate, term, offset] of criteria) {
    const clean = domain === 'phone' ? normalizePhone(term) : term.toLowerCase();
    const match = (value: string | null) => value !== null && (
      predicate === 'exact' ? value.toLowerCase() === clean
      : predicate === 'prefix' ? value.toLowerCase().startsWith(clean) : value.toLowerCase().includes(clean)
    );
    const rows = domain === 'pet' ? petFixtures : clientFixtures;
    const expected = rows.filter((record) => match(domain === 'phone' ? record.phone_normalized : record.name))
      .slice(offset, offset + 20);
    expect(expected.length, name).toBeGreaterThan(0);
    const operator = predicate === 'exact' ? '=' : 'LIKE';
    const query = (domain === 'phone' ? phone : domain === 'pet' ? pet : client)(operator);
    const parameter = predicate === 'exact' ? clean : predicate === 'prefix' ? `${escapedLike(clean)}%` : `%${escapedLike(clean)}%`;
    const values = [parameter, 20, offset];
    const start = performance.now();
    const firstResult = await pool.query(query, values);
    const first = performance.now() - start;
    expect(firstResult.rows.map((record) => record.id), name).toEqual(expected.map((record) => record.id));
    if (domain === 'pet') expect(firstResult.rows.map((record) => record.client_id)).toEqual(expected.map((record) => record.client_id));
    if (name.includes('family duplicates')) expect(firstResult.rows.map((record) => record.id)).toEqual([1, 2]);

    const samples: number[] = [];
    for (let i = 0; i < sampleSize; i += 1) {
      const t = performance.now();
      await pool.query(query, values);
      samples.push(performance.now() - t);
    }
    samples.sort((a, b) => a - b);
    const serverSamples: number[] = [];
    for (let i = 0; i < sampleSize; i += 1) {
      const observation = await pool.query(`EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) ${query}`, values);
      serverSamples.push(observation.rows[0]['QUERY PLAN'][0]['Execution Time']);
    }
    serverSamples.sort((a, b) => a - b);
    const { rows: plan } = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}`, values);
    const details = plan[0]['QUERY PLAN'][0];
    evidence.push({
      name, first, median: (samples[14] + samples[15]) / 2, p95: samples[28],
      max: samples[29], serverMedian: (serverSamples[14] + serverSamples[15]) / 2,
      serverP95: serverSamples[28], serverMax: serverSamples[29],
      plan: JSON.stringify(details, null, 2).replaceAll(schema, 'fixture'),
    });
  }

  if (process.env.POSTGRES_BENCHMARK === '1') {
    const { rows } = await pool.query(`
      SELECT version(), datlocprovider::text AS locale_provider, datlocale AS locale, datctype AS ctype,
        current_setting('shared_buffers') AS shared_buffers, current_setting('TimeZone') AS timezone
      FROM pg_database WHERE datname=current_database()
    `);
    const definitions = (await pool.query('SELECT indexdef FROM pg_indexes WHERE schemaname=$1 ORDER BY indexname', [schema]))
      .rows.map((row) => row.indexdef.replaceAll(schema, 'fixture')).join('\n');
    const output = fileURLToPath(new URL('../../../docs/upgrade/phase-03b-01-artifacts/', import.meta.url));
    await mkdir(output, { recursive: true });
    const table = evidence.map((row) => `| ${row.name} | ${[row.first, row.median, row.p95, row.max, row.serverMedian, row.serverP95, row.serverMax].map((n) => n.toFixed(3)).join(' | ')} |`).join('\n');
    const plans = evidence.map((row, i) => `### ${i + 1}. ${row.name}\n\n\`\`\`json\n${row.plan}\n\`\`\`\n`).join('\n');
    await writeFile(output + 'search-benchmark.md', `# Local PostgreSQL search benchmark

${rows[0].version}. ${platform()} ${arch()}, ${cpus().length} logical CPUs, ${Math.round(totalmem()/2**30)} GiB RAM.
Database locale ${rows[0].locale} (provider ${rows[0].locale_provider}), ctype ${rows[0].ctype}, shared buffers ${rows[0].shared_buffers}, timezone ${rows[0].timezone}. Dataset: ${clients} synthetic clients and ${pets} associated pets.

${sampleSize} sequential warm application and ${sampleSize} separate warm database measurements per category after verifying exact result IDs. Limit 20.
Application timings include node-postgres request, transfer and decoded rows. Database timings use PostgreSQL EXPLAIN ANALYZE execution time with timing instrumentation disabled. A separate execution captures the detailed buffered plan.
First is the initial request in this case after data creation and ANALYZE, with no OS or PostgreSQL cache flush. This is not a cold-cache or hosted/UI measurement. Target ≤1,000 ms per measured category.

| Case | First app ms | Median app ms | p95 app ms | Max app ms | Median DB ms | p95 DB ms | Max DB ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
${table}

## Index definitions

\`\`\`sql
${definitions}
\`\`\`

## EXPLAIN ANALYZE plans

${plans}`);
  }
  for (const row of evidence) expect(Math.max(row.first, row.max), row.name).toBeLessThanOrEqual(1000);
});

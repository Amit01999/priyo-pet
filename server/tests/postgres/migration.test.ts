import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { expect, it } from 'vitest';
import { openPostgres } from '../../src/db/postgres/client.js';

it('restricts the dedicated test role from replacing the bootstrap identity', async () => {
  const connection = await openPostgres('test');
  try {
    await expect(connection.pool.query('UPDATE priyopet_environment.identity SET profile=profile'))
      .rejects.toMatchObject({ code: '42501' });
  } finally {
    await connection.close();
  }
});

it('applies versioned migrations and replays without duplicate records or prototype tables', async () => {
  const connection = await openPostgres('test');
  try {
    const folder = fileURLToPath(new URL('../../drizzle/', import.meta.url));
    await migrate(connection.db, { migrationsFolder: folder });
    const first = await connection.pool.query('SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY id');
    await migrate(connection.db, { migrationsFolder: folder });
    const second = await connection.pool.query('SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY id');
    expect(first.rows).toHaveLength(1);
    expect(second.rows).toEqual(first.rows);
    const namespace = await connection.pool.query(`
      SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='priyopet') AS created,
        (SELECT count(*) FROM pg_tables WHERE schemaname='priyopet') AS business_tables,
        (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_trgm','btree_gist')) AS extensions
    `);
    expect(namespace.rows[0]).toEqual({ created: true, business_tables: '0', extensions: '2' });
  } finally {
    await connection.close();
  }
});

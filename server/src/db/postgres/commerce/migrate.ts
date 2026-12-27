import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';

export const commerceMigrations = fileURLToPath(new URL('../../../../drizzle-commerce', import.meta.url));

/** Use only with a pool opened through the existing local target guard. */
export async function migrateCommerce(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(30901, 3)');
    const { rows } = await client.query<{ ready: boolean }>(`
      SELECT to_regnamespace('priyopet') IS NOT NULL
        AND to_regclass('priyopet_identity.accounts') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS ready
    `);
    if (!rows[0]?.ready)
      throw new Error('Apply the local foundation and identity migrations before commerce.');
    await migrate(drizzle(client), {
      migrationsFolder: commerceMigrations,
      migrationsSchema: 'priyopet_commerce_migrations',
    });
  } finally {
    client.release(true);
  }
}

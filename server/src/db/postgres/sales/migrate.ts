import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';

export const salesMigrations = fileURLToPath(new URL('../../../../drizzle-sales', import.meta.url));

export async function migrateSales(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(30901, 4)');
    const { rows } = await client.query<{ ready: boolean }>(`SELECT
      to_regnamespace('priyopet') IS NOT NULL AND to_regclass('priyopet_identity.accounts') IS NOT NULL
      AND to_regclass('priyopet_commerce.stock_balances') IS NOT NULL AS ready`);
    if (!rows[0]?.ready) throw new Error('Apply the foundation, identity and commerce migrations before sales.');
    await migrate(drizzle(client), { migrationsFolder: salesMigrations, migrationsSchema: 'priyopet_sales_migrations' });
  } finally {
    client.release(true);
  }
}

import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

export const campaignMigrations = fileURLToPath(new URL('../../../../drizzle-campaign', import.meta.url));

export async function migrateCampaign(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(30901, 5)');
    const { rows } = await client.query<{ ready: boolean }>(`SELECT to_regnamespace('priyopet') IS NOT NULL
      AND to_regclass('priyopet_identity.accounts') IS NOT NULL AND to_regclass('priyopet_commerce.product_images') IS NOT NULL
      AND to_regclass('priyopet_sales.order_lines') IS NOT NULL AS ready`);
    if (!rows[0]?.ready) throw new Error('Apply foundation, identity, commerce and sales migrations first.');
    await migrate(drizzle(client), { migrationsFolder: campaignMigrations, migrationsSchema: 'priyopet_campaign_migrations' });
  } finally {
    client.release(true);
  }
}

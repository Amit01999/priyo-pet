import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';

export const identityMigrations = fileURLToPath(new URL('../../../../drizzle-identity', import.meta.url));

/** Call only with a pool opened through the existing local target guard. */
export async function migrateIdentity(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(30901, 2)');
    await migrate(drizzle(client), {
      migrationsFolder: identityMigrations,
      migrationsSchema: 'priyopet_identity_migrations',
    });
  } finally {
    client.release(true);
  }
}

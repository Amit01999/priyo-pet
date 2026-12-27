import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { fileURLToPath } from 'node:url';
import { openPostgres } from '../src/db/postgres/client.js';
import { parsePostgresTarget } from '../src/db/postgres/config.js';
import { normalizePostgresError } from '../src/db/postgres/errors.js';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';

async function main() {
  const [command, value] = process.argv.slice(2);
  const target = parsePostgresTarget(value);
  if (command !== 'ready' && command !== 'migrate' && command !== 'migrate-identity' && command !== 'migrate-commerce' && command !== 'migrate-sales' && command !== 'migrate-campaign') {
    throw new Error('Choose ready, migrate, migrate-identity, migrate-commerce, migrate-sales or migrate-campaign.');
  }
  const connection = await openPostgres(target);
  try {
    if (command === 'ready') {
      const { rows } = await connection.pool.query(`
        SELECT current_setting('server_version') AS version,
          ARRAY(SELECT extname::text FROM pg_extension WHERE extname IN ('pg_trgm', 'btree_gist') ORDER BY extname) AS extensions
      `);
      if (rows[0].extensions.length !== 2) throw new Error('Required PostgreSQL extensions are missing.');
      console.log(JSON.stringify({ target, ...rows[0] }));
      return;
    }

    if (command === 'migrate-identity') {
      await migrateIdentity(connection.pool);
      console.log(JSON.stringify({ target, identityMigrations: 'applied' }));
      return;
    }
    if (command === 'migrate-commerce') {
      await migrateCommerce(connection.pool);
      console.log(JSON.stringify({ target, commerceMigrations: 'applied' }));
      return;
    }
    if (command === 'migrate-sales') {
      await migrateSales(connection.pool);
      console.log(JSON.stringify({ target, salesMigrations: 'applied' }));
      return;
    }
    if (command === 'migrate-campaign') {
      await migrateCampaign(connection.pool);
      console.log(JSON.stringify({ target, campaignAndAssetMigrations: 'applied' }));
      return;
    }
    const client = await connection.pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(30901, 1)');
      await migrate(drizzle(client), {
        migrationsFolder: fileURLToPath(new URL('../drizzle/', import.meta.url)),
      });
      const { rows } = await client.query('SELECT count(*)::int AS applied FROM drizzle.__drizzle_migrations');
      console.log(JSON.stringify({ target, migrations: rows[0].applied }));
    } finally {
      // End the migration session so its advisory lock always disappears.
      client.release(true);
    }
  } finally {
    await connection.close();
  }
}

main().catch((error: unknown) => {
  const kind = normalizePostgresError(error);
  const message = error instanceof Error ? error.message : '';
  const safe = /^(?:Select a PostgreSQL target|Choose ready|POSTGRES_[A-Z_]+ (?:is required|must)|PostgreSQL (?:dev|test) verification failed|Required PostgreSQL extensions|Apply the local foundation and identity migrations)/.test(message);
  console.error(safe ? message : `PostgreSQL command failed (${kind}).`);
  process.exitCode = 1;
});

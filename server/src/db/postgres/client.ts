import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { readPostgresConfig, type PostgresTarget } from './config.js';
import { normalizePostgresError } from './errors.js';

export async function openPostgres(target: PostgresTarget, env = process.env) {
  const config = readPostgresConfig(target, env);
  const pool = new pg.Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: false,
    max: config.max,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
    idleTimeoutMillis: config.idleTimeoutMillis,
    statement_timeout: config.statementTimeoutMillis,
    query_timeout: config.statementTimeoutMillis + 2000,
    lock_timeout: config.lockTimeoutMillis,
    idle_in_transaction_session_timeout: config.statementTimeoutMillis + 5000,
    application_name: `priyopet-foundation-${target}`,
  });
  pool.on('error', (error) => console.warn('PostgreSQL idle connection:', normalizePostgresError(error)));

  try {
    const { rows } = await pool.query<{ verified: boolean }>(`
      SELECT current_database() = $1 AND current_user = $2
        AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
        AND EXISTS (SELECT 1 FROM priyopet_environment.identity
                    WHERE profile = $3 AND purpose = 'priyopet-phase-03b-01') AS verified
      FROM pg_roles r WHERE r.rolname = current_user
    `, [config.database, config.user, target]);
    if (rows[0]?.verified !== true) throw new Error('Unexpected PostgreSQL identity.');
  } catch (error) {
    await pool.end();
    throw new Error(`PostgreSQL ${target} verification failed (${normalizePostgresError(error)}). Check local setup and the environment marker.`);
  }

  let closing: Promise<void> | undefined;
  return { pool, db: drizzle(pool), close: () => closing ??= pool.end() };
}

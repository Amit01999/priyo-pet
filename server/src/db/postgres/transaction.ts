import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { postgresErrorCode } from './errors.js';

type TransactionScope = {
  client: PoolClient;
  db: NodePgDatabase;
};

/**
 * The callback owns database work only. Anything outside PostgreSQL belongs
 * after commit or in a transactional outbox.
 */
export async function runPostgresTransaction<T>(
  pool: Pool,
  work: (scope: TransactionScope) => Promise<T>,
  retries = 0,
): Promise<T> {
  if (!Number.isInteger(retries) || retries < 0 || retries > 3) {
    throw new Error('PostgreSQL conflict retries must be between 0 and 3.');
  }
  for (let attempt = 0; ; attempt += 1) {
    const client = await pool.connect();
    let discard = false;
    let transportError: Error | undefined;
    const onError = (error: Error) => { transportError = error; };
    client.on('error', onError);
    try {
      await client.query('BEGIN');
      const result = await work({ client, db: drizzle(client) });
      if (transportError) throw transportError;
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
      const code = postgresErrorCode(error);
      if (discard || transportError || attempt === retries || (code !== '40001' && code !== '40P01')) throw error;
    } finally {
      client.removeListener('error', onError);
      client.release(discard || Boolean(transportError));
    }
    await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt));
  }
}

import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { openPostgres } from '../../src/db/postgres/client.js';

export async function createFixture() {
  const connection = await openPostgres('test');
  const schema = `priyopet_fixture_${randomUUID().replaceAll('-', '')}`;
  try {
    await connection.pool.query(`CREATE SCHEMA "${schema}"`);
  } catch (error) {
    await connection.close();
    throw error;
  }
  return {
    ...connection, schema,
    async dispose() {
      try {
        // Only this invocation's generated schema, in an identity-checked test DB.
        await connection.pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await connection.close();
      }
    },
  };
}

export async function race<T>(pool: Pool, work: (index: number) => Promise<T>) {
  if (pool.options.max !== undefined && pool.options.max < 2) throw new Error('Concurrency proofs require two pool slots.');
  return Promise.allSettled([work(0), work(1)]);
}

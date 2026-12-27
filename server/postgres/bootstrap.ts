import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { parsePostgresTarget, postgresTargets } from '../src/db/postgres/config.js';

async function bootstrap() {
  const target = parsePostgresTarget(process.argv[2]);
  const port = Number(process.argv[3]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local bootstrap port.');
  const { database, user } = postgresTargets[target];
  // The bootstrap-only role/password matches local.ps1 and is never used by application code.
  const config = { host: '127.0.0.1', port, user: 'postgres', password: `priyopet-${target}-bootstrap-only`,
    ssl: false, connectionTimeoutMillis: 3000 };
  const administrative = new pg.Client({ ...config, database: 'postgres' });
  try {
    await administrative.connect();
    await administrative.query(`CREATE DATABASE "${database}"`);
  } finally {
    await administrative.end();
  }
  const client = new pg.Client({ ...config, database });
  try {
    await client.connect();
    await client.query(`
      SELECT set_config('priyopet.bootstrap_target',$1,false),
             set_config('priyopet.bootstrap_role',$2,false),
             set_config('priyopet.bootstrap_password',$3,false)
    `, [target, user, `priyopet-${target}-only`]);
    await client.query(await readFile(new URL('./bootstrap.sql', import.meta.url), 'utf8'));
  } finally {
    await client.end();
  }
}

bootstrap().catch(() => {
  console.error('Could not initialize the dedicated local PostgreSQL cluster.');
  process.exitCode = 1;
});

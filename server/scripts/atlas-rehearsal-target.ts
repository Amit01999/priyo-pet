import { realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PoolClient } from 'pg';
import { openPostgres } from '../src/db/postgres/client.js';
import { readPostgresConfig } from '../src/db/postgres/config.js';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { latestWorkspaceMigration, migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';

const businessTables=['priyopet_identity.accounts','priyopet_commerce.products','priyopet_sales.orders',
  'priyopet_campaign.campaigns','priyopet_workspace.clients','priyopet_workspace.invoices','priyopet_workspace.message_jobs'];

export async function emptyRehearsalTarget<T>(work:(target:Awaited<ReturnType<typeof openPostgres>>,lock:PoolClient)=>Promise<T>) {
  const {port}=readPostgresConfig('test');
  if(port<55437||port>55489)throw new Error('Select a fresh dedicated loopback rehearsal port');
  const target=await openPostgres('test');
  try {
    const lock=await target.pool.connect();
    try {
      const {rows:[fence]}=await lock.query('SELECT pg_try_advisory_lock(30993,1) AS locked');
      if(!fence.locked)throw new Error('The isolated rehearsal target is in use');
      for(const table of businessTables){
        const {rows:[relation]}=await lock.query('SELECT to_regclass($1) IS NOT NULL AS present',[table]);
        if(relation.present&&(await lock.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount)
          throw new Error('The isolated rehearsal target already contains business data');
      }
      return await work(target,lock);
    }finally{lock.release(true);}
  }finally{await target.close();}
}

export async function prepareRehearsalTarget() {
  await emptyRehearsalTarget(async target=>{
    await migrate(target.db,{migrationsFolder:fileURLToPath(new URL('../drizzle/',import.meta.url))});
    await migrateIdentity(target.pool);
    await migrateCommerce(target.pool);
    await migrateSales(target.pool);
    await migrateCampaign(target.pool);
    await migrateWorkspace(target.pool);
  });
}

export async function requireRehearsalSchema(lock:PoolClient) {
  const {rows:[version]}=await lock.query('SELECT name FROM priyopet_workspace.schema_versions ORDER BY name DESC LIMIT 1');
  if(version?.name!==latestWorkspaceMigration)throw new Error('Run prepare-rehearsal for the selected isolated test target');
}

export async function protectedAtlasRoot() {
  const parent=await realpath(resolve('postgres.local'));
  const root=await realpath(join(parent,'atlas-round93'));
  if(dirname(root)!==parent)throw new Error('Use the protected Atlas rehearsal location');
  return root;
}

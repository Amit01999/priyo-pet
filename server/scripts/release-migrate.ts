import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';
import { readReleaseConfig } from '../src/db/postgres/application/releaseConfig.js';
import { parseNeonUrl } from '../src/db/postgres/application/neonConfig.js';

async function migrationTarget() {
  if (process.env.PRIYOPET_RELEASE_DATABASE_PROVIDER === 'neon') {
    const profile = process.env.PRIYOPET_RELEASE_PROFILE;
    if (profile !== 'staging' && profile !== 'production') throw new Error('Select an explicit Neon release profile');
    const database = parseNeonUrl(process.env.PRIYOPET_RELEASE_MIGRATOR_URL ?? '', 'migration', profile);
    if (database.host !== process.env.PRIYOPET_NEON_MIGRATION_HOST) throw new Error('Check the approved Neon direct hostname');
    return { profile, database, neon: true };
  }
  const config=readReleaseConfig(process.env);
  const url=new URL(process.env.PRIYOPET_RELEASE_MIGRATOR_URL??'');
  const {caFile,host,port,database}=config.database;
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!==host||Number(url.port||5432)!==port||
    url.pathname!=='/'+database||url.username!=='priyopet_release_migrator'||!url.password||url.search||url.hash)
    throw new Error('Migrator must target the separately marked release database');
  return {profile:config.profile,neon:false,database:{host,port,database,user:url.username,password:decodeURIComponent(url.password),
    ssl:{ca:await readFile(caFile,'utf8'),rejectUnauthorized:true}}};
}

async function main(){
  const action=process.argv[2]??'inspect';
  if(!['inspect','apply'].includes(action))throw new Error('Unknown migration action');
  const target=await migrationTarget();
  if(action==='apply'&&process.env.PRIYOPET_RELEASE_MIGRATION_APPROVED!==target.profile)
    throw new Error('Explicit target-specific approval is required');
  const pool=new pg.Pool({...target.database,connectionTimeoutMillis:5000,max:2,
    application_name:'priyopet-release-migrator'});
  const client=await pool.connect().catch(async error=>{await pool.end();throw error;});
  try{
    const {rows}=await client.query<{ok:boolean}>(`SELECT current_database()=$1 AND current_user=$2
      AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND (SELECT count(*)=1 AND bool_and(profile=$3) FROM priyopet_environment.release_identity)
      AND NOT EXISTS(SELECT 1 FROM pg_roles elevated WHERE elevated.rolname='neon_superuser' AND pg_has_role(elevated.oid,'MEMBER'))
      AND ($4::boolean OR EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl))
      AND (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_trgm','btree_gist'))=2 AS ok
      FROM pg_roles r WHERE r.rolname=current_user`,[target.database.database,target.database.user,target.profile,target.neon]);
    if(!rows[0]?.ok)throw new Error('Release identity or prerequisites did not match');
    const plan=['foundation','identity','commerce','sales','campaign','workspace'];
    console.info(JSON.stringify({action,profile:target.profile,plan}));
    if(action==='inspect')return;
    await client.query('SELECT pg_advisory_lock(30901,20)');
    await migrate(drizzle(client),{migrationsFolder:fileURLToPath(new URL('../drizzle/',import.meta.url))});
    await migrateIdentity(pool);
    await migrateCommerce(pool);
    await migrateSales(pool);
    await migrateCampaign(pool);
    await migrateWorkspace(pool);
    console.info('Release schema migrations applied');
  }finally{client.release(true);await pool.end();}
}
void main().catch(()=>{console.error('Release migration stopped. Check target approval, TLS and schema prerequisites.');process.exitCode=1;});

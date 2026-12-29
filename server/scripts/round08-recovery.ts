import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';
import { join, resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { openPostgres } from '../src/db/postgres/client.js';
import { readPostgresConfig } from '../src/db/postgres/config.js';
import { describePrivateFiles } from './private-backup-manifest.js';

const schemas=['priyopet_identity','priyopet_commerce','priyopet_sales','priyopet_campaign','priyopet_files','priyopet_workspace'];
const identifier=(name:string)=>{
  if(!/^[a-z_][a-z0-9_]*$/.test(name))throw new Error('Invalid snapshot identifier');
  return '"'+name+'"';
};
const checkedConfig=(variable:string,port:number)=>{
  const config=readPostgresConfig('test',{POSTGRES_TEST_DATABASE_URL:process.env[variable]});
  if(config.port!==port)throw new Error('Unexpected rehearsal port');
  return config;
};
type Config=ReturnType<typeof checkedConfig>;
async function archiveTool(binary:string,config:Config,args:string[]){
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^PG/i.test(key)));
  await new Promise<void>((resolve,reject)=>{
    const child=spawn(binary,['--host',config.host,'--port',String(config.port),'--username',config.user,
      '--dbname',config.database,'--no-password',...args],{windowsHide:true,stdio:'ignore',
      env:{...env,PGPASSWORD:config.password,PGSSLMODE:'disable'}});
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve():reject(new Error('Archive command failed')));
  });
}
async function checksum(file:string){
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(file))hash.update(bytes);
  return hash.digest('hex');
}
async function inventory(client:PoolClient,scope=schemas){
  const tables=await client.query<{schema:string;name:string}>(`SELECT table_schema AS schema,table_name AS name
    FROM information_schema.tables WHERE table_schema=ANY($1::text[]) AND table_type='BASE TABLE'
    ORDER BY table_schema,table_name`,[scope]);
  const results:Record<string,{rows:number;fingerprint:string}>={};
  for(const {schema,name} of tables.rows){
    const relation=identifier(schema)+'.'+identifier(name);
    const row=relation==='"priyopet_workspace"."schema_versions"'?"to_jsonb(x)-'applied_at'":'to_jsonb(x)';
    const snapshot=await client.query(`SELECT count(*)::int AS rows,encode(sha256(convert_to(coalesce(
      string_agg(encode(sha256(convert_to((${row})::text,'UTF8')),'hex'),'' ORDER BY (${row})::text),''),'UTF8')),'hex')
      AS fingerprint FROM ${relation} x`);
    results[schema+'.'+name]=snapshot.rows[0];
  }
  return results;
}

async function rowDigests(client:PoolClient,table:string) {
  const relation=table.split('.').map(identifier).join('.');
  const keys=await client.query<{name:string}>(`SELECT a.attname AS name FROM pg_index i
    CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS key(number,position)
    JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=key.number
    WHERE i.indrelid=to_regclass($1) AND i.indisprimary ORDER BY key.position`,[table]);
  if(!keys.rows.length)return null;
  const fields=keys.rows.map(({name})=>'x.'+identifier(name)).join(',');
  const row=table==='priyopet_workspace.schema_versions'?"to_jsonb(x)-'applied_at'":'to_jsonb(x)';
  const {rows}=await client.query<{key:string;fingerprint:string}>(`SELECT
    encode(sha256(convert_to(jsonb_build_array(${fields})::text,'UTF8')),'hex') AS key,
    encode(sha256(convert_to((${row})::text,'UTF8')),'hex') AS fingerprint FROM ${relation} x`);
  return new Map(rows.map(value=>[value.key,value.fingerprint]));
}

function recoveryDisposition(table:string) {
  if(table.startsWith('priyopet_workspace.'))return 'preserve_postgres_for_forward_recovery';
  if(table.startsWith('priyopet_identity.'))return 'review_account_changes_and_revoke_sessions';
  if(table.startsWith('priyopet_files.'))return 'retain_references_and_verify_asset_manifest';
  if(table.startsWith('priyopet.') || table.startsWith('drizzle.'))return 'retain_migration_versions';
  return 'review_source_compatible_changes_and_financial_evidence';
}

// Test-only replacement for a missing native archive tool. Recreate the
// schema from checked migrations and restore typed rows inside one transaction.
// The generated file contains only synthetic data and stays in postgres.local.
async function restoreFixture(source:PoolClient,target:Awaited<ReturnType<typeof openPostgres>>,file:string,tables:string[]){
  const records:Record<string,string>={};
  for(const table of tables){
    const relation=table.split('.').map(identifier).join('.');
    const {rows}=await source.query(`SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb)::text AS contents FROM ${relation} t`);
    records[table]=rows[0].contents;
  }
  await writeFile(file,JSON.stringify(records),{flag:'wx'});
  const expected=await checksum(file);
  const restored=JSON.parse(await readFile(file,'utf8')) as Record<string,string>;
  if(await checksum(file)!==expected)throw new Error('Snapshot checksum mismatch');
  await migrate(target.db,{migrationsFolder:fileURLToPath(new URL('../drizzle/',import.meta.url))});
  await migrateIdentity(target.pool);
  await migrateCommerce(target.pool);
  await migrateSales(target.pool);
  await migrateCampaign(target.pool);
  await migrateWorkspace(target.pool);
  const session=await target.pool.connect();
  try{
    await session.query('BEGIN');
    const relations=await session.query<{child:string;parent:string}>(`SELECT a.nspname||'.'||c.relname AS child,
      b.nspname||'.'||p.relname AS parent FROM pg_constraint f
      JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace a ON a.oid=c.relnamespace
      JOIN pg_class p ON p.oid=f.confrelid JOIN pg_namespace b ON b.oid=p.relnamespace
      WHERE f.contype='f' AND a.nspname=ANY($1::text[]) AND b.nspname=ANY($1::text[]) AND c.oid<>p.oid`,[schemas]);
    const pending=new Set(tables.filter(name=>restored[name]!=='[]'&&name!=='priyopet_workspace.schema_versions'));
    // Historical rows must not generate fresh stock effects or audit entries.
    // FK and check constraints remain enforced. Trigger changes are confined
    // to this isolated transaction and must be reversed before committing.
    const triggers=await session.query<{table_name:string;trigger_name:string}>(`SELECT n.nspname||'.'||c.relname AS table_name,t.tgname AS trigger_name
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE NOT t.tgisinternal AND t.tgenabled='O' AND n.nspname=ANY($1::text[])`,[schemas]);
    for(const row of triggers.rows)await session.query('ALTER TABLE '+row.table_name.split('.').map(identifier).join('.')+' DISABLE TRIGGER '+identifier(row.trigger_name));
    while(pending.size){
      const next=[...pending].find(name=>!relations.rows.some(pair=>pair.child===name&&pending.has(pair.parent)));
      if(!next)throw new Error('Circular foreign-key dependency requires a native archive');
      const relation=next.split('.').map(identifier).join('.');
      await session.query(`INSERT INTO ${relation} OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::${relation},$1::jsonb)`,[restored[next]]);
      pending.delete(next);
    }
    for(const row of triggers.rows)await session.query('ALTER TABLE '+row.table_name.split('.').map(identifier).join('.')+' ENABLE TRIGGER '+identifier(row.trigger_name));
    const sequences=await session.query<{schema:string;table_name:string;column_name:string;sequence:string}>(`SELECT table_schema AS schema,table_name,column_name,
      pg_get_serial_sequence(format('%I.%I',table_schema,table_name),column_name) AS sequence
      FROM information_schema.columns WHERE table_schema=ANY($1::text[]) AND (is_identity='YES' OR column_default LIKE 'nextval%')`,[schemas]);
    for(const row of sequences.rows){
      const table=identifier(row.schema)+'.'+identifier(row.table_name);
      await session.query(`SELECT setval($1,coalesce(max(${identifier(row.column_name)}),1),count(*)>0) FROM ${table}`,[row.sequence]);
    }
    const current=await inventory(session);
    const expectedRows=await inventory(source);
    for(const name of tables){
      if(name==='priyopet_workspace.schema_versions'){
        const actual=await session.query('SELECT name,digest FROM priyopet_workspace.schema_versions ORDER BY name');
        const versions=await source.query('SELECT name,digest FROM priyopet_workspace.schema_versions ORDER BY name');
        if(JSON.stringify(actual.rows)!==JSON.stringify(versions.rows))throw new Error('Schema versions differ');
      }else if(current[name]?.fingerprint!==expectedRows[name].fingerprint)throw new Error('Fixture comparison failed');
    }
    await session.query('COMMIT');
  }catch(error){
    await session.query('ROLLBACK');
    throw error;
  }finally{session.release(true);}
}
async function main(){
  const [action='inspect']=process.argv.slice(2);
  if(!['inspect','restore-test','restore-fixture','rollback-check','inspect-native','restore-native','rollback-native','reconcile-native'].includes(action)||process.env.NODE_ENV==='production')
    throw new Error('Invalid operation');
  const native=action.endsWith('-native');
  const override=process.env.PRIYOPET_ROUND08_RESTORE_PORT;
  const targetPort=override===undefined?(native?55436:55435):Number(override);
  if(override!==undefined&&(!/^\d{5}$/.test(override)||targetPort<55437||targetPort>55489))
    throw new Error('Select a fresh dedicated loopback rehearsal port');
  const scope=native?[...schemas,'priyopet','drizzle']:schemas;
  const sourceConfig=checkedConfig('POSTGRES_TEST_DATABASE_URL',55434);
  const targetConfig=checkedConfig('PRIYOPET_ROUND08_RESTORE_URL',targetPort);
  const source=await openPostgres('test');
  try{
    const target=await openPostgres('test',{POSTGRES_TEST_DATABASE_URL:process.env.PRIYOPET_ROUND08_RESTORE_URL});
    try{
      const marker=await source.pool.query("SELECT to_regclass('round08_fixture.runs') AS fixture");
      if(!marker.rows[0].fixture)throw new Error('Expected a dedicated Round 8 fixture');
      const present=await target.pool.query('SELECT count(*)::int AS count FROM pg_namespace WHERE nspname=ANY($1::text[])',[scope]);
      const empty=present.rows[0].count===0;
      if(action==='inspect'||action==='inspect-native'){
        console.info(JSON.stringify({dryRun:true,source:55434,target:targetPort,empty}));
        return;
      }
      if(action==='rollback-check'||action==='rollback-native'||action==='reconcile-native'){
        if(empty)throw new Error('Restore the reference snapshot first');
        const a=await source.pool.connect();
        const b=await target.pool.connect();
        try{
          await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          const [current,original]=await Promise.all([inventory(a,scope),inventory(b,scope)]);
          const changed=[...new Set([...Object.keys(current),...Object.keys(original)])].filter(
            table=>current[table]?.fingerprint!==original[table]?.fingerprint);
          if(action==='reconcile-native'){
            const differences=[];
            for(const table of changed){
              const [currentKeys,originalKeys]=await Promise.all([rowDigests(a,table),rowDigests(b,table)]);
              const counts=currentKeys&&originalKeys?{
                added:[...currentKeys.keys()].filter(key=>!originalKeys.has(key)).length,
                changed:[...currentKeys].filter(([key,hash])=>originalKeys.has(key)&&originalKeys.get(key)!==hash).length,
                missing:[...originalKeys.keys()].filter(key=>!currentKeys.has(key)).length,
              }:{currentRows:current[table]?.rows??null,baselineRows:original[table]?.rows??null};
              differences.push({table,...counts,disposition:recoveryDisposition(table)});
            }
            console.info(JSON.stringify({dryRun:true,changedTables:changed.length,rollbackAllowed:changed.length===0,differences}));
          }else console.info(JSON.stringify({dryRun:true,changed,rollbackAllowed:changed.length===0}));
          if(changed.length)process.exitCode=2;
        }finally{a.release(true);b.release(true);}
        return;
      }
      if(!empty||process.env.PRIYOPET_ROUND08_RESTORE_APPROVED!=='1')throw new Error('Restore requires empty target and explicit approval');
      const directory=resolve('postgres.local','round08-archives');
      await mkdir(directory,{recursive:true});
      if(await realpath(directory)!==directory)throw new Error('Invalid archive root');
      const logical=action==='restore-fixture';
      const archive=join(directory,randomUUID()+(logical?'.json':'.dump'));
      const bin=await realpath(process.env.PRIYOPET_SQL_ARCHIVE_BIN??'');
      const executable=(name:string)=>join(bin,name+(process.platform==='win32'?'.exe':''));
      const snapshot=await source.pool.connect();
      try{
        await snapshot.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const ref=await snapshot.query('SELECT pg_export_snapshot() AS id');
        const original=await inventory(snapshot,scope);
        const privateFiles=await describePrivateFiles(snapshot);
        if(!original['priyopet_workspace.private_files']?.rows||!original['priyopet_workspace.invoices']?.rows)
          throw new Error('The rehearsal requires private files and financial records');
        if(logical)await restoreFixture(snapshot,target,archive,Object.keys(original));
        else await archiveTool(executable('pg_dump'),sourceConfig,['--format=custom','--no-owner','--no-privileges',
          '--snapshot='+ref.rows[0].id,'--file='+archive,...scope.flatMap(name=>['--schema',name])]);
        const digest=await checksum(archive);
        if(!logical){
          await archiveTool(executable('pg_restore'),targetConfig,['--list',archive]);
          if(await checksum(archive)!==digest)throw new Error('Archive changed before restore');
          await archiveTool(executable('pg_restore'),targetConfig,['--single-transaction','--exit-on-error','--no-owner','--no-privileges',archive]);
        }
        const restored=await target.pool.connect();
        try{
          await restored.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          const comparison=await inventory(restored,scope);
          if(JSON.stringify(original)!==JSON.stringify(comparison))throw new Error('Restored data differs from the exported snapshot');
          const recovered=await describePrivateFiles(restored);
          if(JSON.stringify(privateFiles)!==JSON.stringify(recovered))throw new Error('Private file versions did not restore');
          const summary={kind:logical?'synthetic-logical':'pg_dump',schemas:scope.length,tables:Object.keys(original).length,
            rows:Object.values(original).reduce((n,row)=>n+row.rows,0),privateFiles:original['priyopet_workspace.private_files'].rows,
            invoices:original['priyopet_workspace.invoices'].rows,verified:true};
          await writeFile(archive+'.manifest.json',JSON.stringify({digest,summary,privateFiles},null,2),{flag:'wx',mode:0o600});
          console.info(JSON.stringify(summary));
        }finally{restored.release(true);}
      }finally{snapshot.release(true);}
    }finally{await target.close();}
  }finally{await source.close();}
}
main().catch((error:unknown)=>{
  const code=(error as {code?:string}).code;
  console.error('Round 8 recovery stopped'+(code&&/^[A-Z0-9_]+$/.test(code)?' ('+code+')':'')+'. Check the isolated target markers, archive tools, fixture data and restore authorization.');
  process.exitCode=1;
});

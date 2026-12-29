import { createReadStream } from 'node:fs';
import { copyFile, link, lstat, mkdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { openPostgres } from '../src/db/postgres/client.js';
import { readPostgresConfig } from '../src/db/postgres/config.js';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import { describePrivateFiles, privateFileManifest, recoveryDigest } from './private-backup-manifest.js';

function run(executable:string,args:string[],env?:NodeJS.ProcessEnv) {
  return new Promise<void>((ok,fail)=>{
    const proc=spawn(executable,args,{env,windowsHide:true,stdio:'ignore'});
    proc.once('error',fail);
    proc.once('exit',code=>{if(code===0)ok();else fail(new Error('PostgreSQL archive command failed'));});
  });
}

async function digest(file:string) {
  const hash=createHash('sha256');
  for await(const data of createReadStream(file)) hash.update(data);
  return hash.digest('hex');
}
const keyPattern=/^\d{4}-\d{2}-\d{2}-[a-f\d-]{36}\.dump$/;
const recoveryManifest=z.object({ archive: recoveryDigest, privateFiles: privateFileManifest }).strict();
const applicationSchemas=['priyopet_identity','priyopet_commerce','priyopet_sales','priyopet_campaign','priyopet_files','priyopet_workspace'];
function processEnvironment(password:string) {
  const inherited=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^PG/i.test(name)));
  return {...inherited,PGPASSWORD:password,PGSSLMODE:'disable'};
}

async function missingPathOnly(path:string) {
  try {
    await lstat(path);
    return false;
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==='ENOENT')return true;
    throw error;
  }
}

async function checkedFile(root:string,key:string) {
  if(!keyPattern.test(key))throw new Error('Invalid archive key');
  const path=resolve(root,key);
  if((await realpath(path))!==path||!(await lstat(path)).isFile())throw new Error('Use a regular archive file within its approved root');
  return path;
}
async function readRecoveryManifest(archive:string, expected:string) {
  const file=archive+'.json';
  if(await missingPathOnly(file)) return null;
  if(await realpath(file)!==file || !(await lstat(file)).isFile()) throw new Error('Invalid recovery sidecar');
  const manifest=recoveryManifest.parse(JSON.parse(await readFile(file,'utf8')));
  if(manifest.archive!==expected) throw new Error('Recovery sidecar and archive do not agree');
  return manifest;
}
async function copyRoot(local:string) {
  if(process.env.PRIYOPET_SQL_SEPARATE_BACKUP_APPROVED!=='1'||!process.env.PRIYOPET_SQL_SEPARATE_BACKUP_DIR)
    throw new Error('Configure separately approved backup storage');
  const other=await realpath(process.env.PRIYOPET_SQL_SEPARATE_BACKUP_DIR);
  const sameDrive=(value:string)=>process.platform==='win32'?value.toLowerCase():value;
  if(sameDrive(resolve(local))===sameDrive(resolve(other))||!(await stat(other)).isDirectory())
    throw new Error('Separate storage must use a different directory');
  return other;
}

async function mirrorArchive(source:string,target:string,expected:string) {
  const temp=target+'.'+randomUUID()+'.staged';
  try {
    await copyFile(source,temp,constants.COPYFILE_EXCL);
    if(await digest(temp)!==expected)throw new Error('Separate storage checksum failed');
    try { await link(temp,target); } catch (error) {
      if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
    }
  } finally {
    await unlink(temp).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});
  }
}

async function mirrorBackup(lock:PoolClient,dir:string,separate:string,key:string) {
  const source=await checkedFile(dir,key);
  const {rows:[record]}=await lock.query<{digest:string}>(`SELECT digest FROM priyopet_workspace.backup_runs
    WHERE artifact_key=$1 AND local_pruned_at IS NULL`,[key]);
  if(!record||await digest(source)!==record.digest)throw new Error('Local archive and manifest must agree');
  await mirrorArchive(source,resolve(separate,key),record.digest);
  const copy=await checkedFile(separate,key);
  if(await digest(copy)!==record.digest)throw new Error('Separate archive does not match the manifest');
  if(await readRecoveryManifest(source,record.digest)){
    const sha=await digest(source+'.json');
    await mirrorArchive(source+'.json',copy+'.json',sha);
    if(await digest(copy+'.json')!==sha) throw new Error('Separate recovery sidecar differs');
  }
  await lock.query('UPDATE priyopet_workspace.backup_runs SET separate_copy_at=now() WHERE artifact_key=$1',[key]);
}

async function main() {
  if(process.env.PRIYOPET_SQL_ISOLATED!=='1'||process.env.NODE_ENV==='production') throw new Error('Use the dedicated synthetic environment');
  const archiveBin=process.env.PRIYOPET_SQL_ARCHIVE_BIN;
  if(!archiveBin) throw new Error('Set an explicit local PostgreSQL tool directory');
  const bin=await realpath(archiveBin);
  const extension=process.platform==='win32'?'.exe':'';
  const base=resolve('postgres.local','workspace-backups');
  await mkdir(base,{recursive:true});
  const dir=await realpath(base);
  const connection=await openPostgres('dev');
  try {
    const [action,key]=process.argv.slice(2);
    if(action==='restore-due'){
      const {rows:[status]}=await connection.pool.query(`SELECT
        NOT EXISTS(SELECT 1 FROM priyopet_workspace.backup_runs
          WHERE date_trunc('month',restored_at AT TIME ZONE 'Asia/Dhaka')=date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')) AS due,
        (SELECT artifact_key FROM priyopet_workspace.backup_runs WHERE retain_until>now() AND verified_at IS NOT NULL
          ORDER BY created_at DESC LIMIT 1) AS candidate`);
      console.info(JSON.stringify(status));
      return;
    }
    if((action==='mirror'||action==='prune-local')){
      const separate=await copyRoot(dir);
      const lock=await connection.pool.connect();
      try {
        await lock.query('SELECT pg_advisory_lock(30901,13)');
        if(action==='mirror'){
          if(!key||!keyPattern.test(key))throw new Error('Specify a local archive key');
          await mirrorBackup(lock,dir,separate,key);
          console.info('Separate backup copy recorded.');
        } else {
          if(process.env.PRIYOPET_SQL_LOCAL_BACKUP_RETENTION_APPROVED!=='1')throw new Error('Local pruning requires an approved retention policy');
          const {rows}=await lock.query<{artifact_key:string;digest:string}>(`SELECT b.artifact_key,b.digest FROM priyopet_workspace.backup_runs b
            WHERE b.retain_until<=now() AND b.local_pruned_at IS NULL AND b.separate_copy_at IS NOT NULL
            AND EXISTS(SELECT 1 FROM priyopet_workspace.backup_runs newer WHERE newer.created_at>b.created_at
              AND newer.restored_at IS NOT NULL AND newer.local_pruned_at IS NULL)
            ORDER BY b.created_at LIMIT 30`);
          for(const record of rows) {
            const mirror=await checkedFile(separate,record.artifact_key);
            if(await digest(mirror)!==record.digest)throw new Error('Separate archive does not match its manifest');
            if(!keyPattern.test(record.artifact_key))throw new Error('Invalid archive key in manifest');
            const local=await missingPathOnly(resolve(dir,record.artifact_key))?null:await checkedFile(dir,record.artifact_key);
            if(local){
              if(await digest(local)!==record.digest)throw new Error('Local archive does not match its manifest');
              const hasManifest=await readRecoveryManifest(local,record.digest);
              if(hasManifest && (!(await readRecoveryManifest(mirror,record.digest)) ||
                await digest(local+'.json')!==await digest(mirror+'.json')))
                throw new Error('Retain the local copy until the recovery sidecar is mirrored');
              await unlink(local);
              if(hasManifest) await unlink(local+'.json');
            }
            await lock.query('UPDATE priyopet_workspace.backup_runs SET local_pruned_at=now() WHERE artifact_key=$1',[record.artifact_key]);
          }
          console.info(JSON.stringify({prunedLocalArchives:rows.length}));
        }
      } finally { lock.release(true); }
      return;
    }
    if((action==='verify'||action==='restore-test') && key && keyPattern.test(key)){
      const record=await connection.pool.query<{digest:string;local_pruned_at:Date|null}>(
        'SELECT digest,local_pruned_at FROM priyopet_workspace.backup_runs WHERE artifact_key=$1',[key]);
      if(!record.rows[0])throw new Error('Archive needs a matching manifest');
      const archive=await checkedFile(record.rows[0].local_pruned_at?await copyRoot(dir):dir,key);
      const checksum=await digest(archive);
      if(record.rows[0].digest!==checksum) throw new Error('Archive checksum differs from its manifest');
      const manifest=await readRecoveryManifest(archive,checksum);
      await run(join(bin,'pg_restore'+extension),['--list',archive]);
      if(action==='verify'){
        await connection.pool.query('UPDATE priyopet_workspace.backup_runs SET verified_at=now() WHERE artifact_key=$1',[key]);
        console.info('Synthetic archive catalogue and checksum verified.');
        return;
      }
      if(process.env.PRIYOPET_SQL_RESTORE_EMPTY_TEST!=='1') throw new Error('Authorize restoring to the empty synthetic test profile');
      const targetConfig=readPostgresConfig('test');
      const target=await openPostgres('test');
      try {
        const sessions=await target.pool.connect();
        try {
          await sessions.query('SELECT pg_advisory_lock(30901,14)');
          const {rows}=await sessions.query(
            'SELECT 1 FROM information_schema.schemata WHERE schema_name=ANY($1::text[])',
            [applicationSchemas]);
          if(rows.length) throw new Error('The test destination already contains application schemas');
          await run(join(bin,'pg_restore'+extension),['--host',targetConfig.host,'--port',String(targetConfig.port),
            '--username',targetConfig.user,'--dbname',targetConfig.database,'--exit-on-error','--single-transaction',
            '--no-owner','--no-privileges',...applicationSchemas.flatMap(name=>['--schema',name]),archive],processEnvironment(targetConfig.password));
          const {rows:[restored]}=await sessions.query(`SELECT count(*)::int AS count FROM information_schema.schemata
            WHERE schema_name=ANY($1::text[])`,[applicationSchemas]);
          if(restored.count!==applicationSchemas.length) throw new Error('The restored schema set is incomplete');
          if(!manifest) {
            console.info('Legacy database archive restored. Capture a new manifest for combined restore evidence.');
            return;
          }
          await sessions.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          const restoredFiles=await describePrivateFiles(sessions);
          await sessions.query('COMMIT');
          if(JSON.stringify(restoredFiles)!==JSON.stringify(manifest.privateFiles))
            throw new Error('Restored attachment bytes or ownership differ from the capture manifest');
          await connection.pool.query('UPDATE priyopet_workspace.backup_runs SET restored_at=now() WHERE artifact_key=$1',[key]);
          console.info(JSON.stringify({ restored:true, privateFiles:restoredFiles.files, active:restoredFiles.active, bytes:restoredFiles.bytes }));
        } finally { sessions.release(true); }
      } finally { await target.close(); }
      return;
    }
    if(action!=='create'&&action!=='schedule-once') throw new Error('Choose create, schedule-once, verify, mirror, prune-local, restore-due or restore-test');
    const lock=await connection.pool.connect();
    try {
      await lock.query('SELECT pg_advisory_lock(30901,13)');
      const startTime=action==='schedule-once'?z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).default('00:00')
        .parse(process.env.PRIYOPET_SQL_BACKUP_DHAKA_START):'00:00';
      const {rows:[clock]}=await lock.query(`SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS day,
         (now() AT TIME ZONE 'Asia/Dhaka')::time>=$1::time AS due,
         (SELECT artifact_key FROM priyopet_workspace.backup_runs
          WHERE created_at >= ((now() AT TIME ZONE 'Asia/Dhaka')::date::timestamp AT TIME ZONE 'Asia/Dhaka')
          ORDER BY created_at DESC,artifact_key DESC LIMIT 1) AS existing`,[startTime]);
      const mirrorEnabled=action==='schedule-once'&&process.env.PRIYOPET_SQL_SEPARATE_BACKUP_APPROVED==='1';
      if(action==='schedule-once'&&!clock.due)return;
      if(action==='schedule-once'&&clock.existing){
        if(mirrorEnabled){
          const prior=await lock.query('SELECT 1 FROM priyopet_workspace.backup_runs WHERE artifact_key=$1 AND separate_copy_at IS NOT NULL',[clock.existing]);
          if(!prior.rows.length)await mirrorBackup(lock,dir,await copyRoot(dir),clock.existing);
        }
        return;
      }
      const name=clock.day+'-'+randomUUID()+'.dump';
      const file=join(dir,name);
      const config=readPostgresConfig('dev');
      await lock.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[snapshot]}=await lock.query<{id:string}>('SELECT pg_export_snapshot() AS id');
      const privateFiles=await describePrivateFiles(lock);
      await run(join(bin,'pg_dump'+extension),['--host',config.host,'--port',String(config.port),'--username',config.user,
        '--dbname',config.database,'--no-owner','--no-privileges','--format','custom','--file',file,
        '--snapshot='+snapshot.id,...applicationSchemas.flatMap(schema=>['--schema',schema])],processEnvironment(config.password));
      await lock.query('COMMIT');
      const archive=await digest(file);
      await writeFile(file+'.json',JSON.stringify({ archive, privateFiles }),{flag:'wx',mode:0o600});
      await lock.query(`INSERT INTO priyopet_workspace.backup_runs(artifact_key,digest,retain_until)
        VALUES ($1,$2,now()+interval '30 days')`,[name,archive]);
      if(mirrorEnabled)await mirrorBackup(lock,dir,await copyRoot(dir),name);
      console.info('Synthetic backup created and manifest saved.');
    } finally { lock.release(true); }
  }finally{await connection.close();}
}
void main().catch(()=>{console.error('Local archive operation failed. Check the dedicated profile, tools and manifest.');process.exitCode=1;});

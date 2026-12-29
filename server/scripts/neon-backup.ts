import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readFile, readdir, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { rootCertificates } from 'node:tls';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { z } from 'zod';
import { parseNeonUrl } from '../src/db/postgres/application/neonConfig.js';
import { describePrivateFiles, privateFileManifest } from './private-backup-manifest.js';

function successful(child: ChildProcess) {
  return new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('Archive tool failed')));
  });
}

const backupDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', dateStyle: 'short' });
const localManifest = z.object({ profile: z.enum(['staging', 'production']), archive: z.literal('database.dump.age'),
  capturedAt: z.string().datetime(), bytes: z.number().int().positive(), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  privateFiles: privateFileManifest, independentCopy: z.literal(false) });

async function hasDailyArchive(directory: string, profile: 'staging' | 'production', capturedAt: Date) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^priyopet-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
    const folder = join(directory, entry.name);
    const manifest = await readFile(join(folder, 'manifest.json'), 'utf8').then(raw => localManifest.safeParse(JSON.parse(raw))).catch(() => undefined);
    if (!manifest?.success || manifest.data.profile !== profile ||
        backupDay.format(new Date(manifest.data.capturedAt)) !== backupDay.format(capturedAt)) continue;
    const archive = join(folder, manifest.data.archive);
    if (await stat(archive).then(info => info.size, () => 0) !== manifest.data.bytes) continue;
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(archive)) digest.update(chunk);
    if (digest.digest('hex') === manifest.data.sha256) return true;
  }
  return false;
}

async function main() {
  const [action = 'inspect', taskProfile, ...extra] = process.argv.slice(2);
  if (action === 'inspect') {
    console.info(JSON.stringify({ dryRun: true, actions:['capture-local','schedule-local','backup'],
      needs: ['approved direct Neon reader', 'PostgreSQL client', 'age recipient'], requiredForIndependentBackup:'private S3 archive' }));
    return;
  }
  if (extra.length || (taskProfile && action !== 'schedule-local')) throw new Error('Unexpected backup command argument');
  let environment: Record<string, string | undefined> = process.env;
  if (taskProfile) {
    const profile = z.enum(['staging', 'production']).parse(taskProfile);
    const folder = await realpath(resolve('postgres.local', 'neon-' + profile));
    const configPath = join(folder, 'backup-task.env');
    if (!(await lstat(configPath)).isFile()) throw new Error('Task settings must be a regular file');
    environment = parseEnv(await readFile(configPath, 'utf8'));
    if (environment.PRIYOPET_RELEASE_PROFILE !== profile) throw new Error('Backup task profile mismatch');
  }
  const settings = z.object({
    PRIYOPET_RELEASE_PROFILE: z.enum(['staging','production']),
    PRIYOPET_BACKUP_APPROVED: z.enum(['staging','production']),
    PRIYOPET_NEON_BACKUP_URL: z.string().min(1),
    PRIYOPET_NEON_BACKUP_HOST: z.string().min(1),
    PRIYOPET_BACKUP_DIRECTORY: z.string().min(1),
    PRIYOPET_BACKUP_PG_DUMP: z.string().min(1),
    PRIYOPET_BACKUP_AGE: z.string().min(1),
    PRIYOPET_BACKUP_AGE_RECIPIENT: z.string().regex(/^age1[a-z0-9]{58,4096}$/),
    PRIYOPET_BACKUP_FENCED_ONLY:z.enum(['0','1']).default('0'),
  }).parse(environment);
  const profile = settings.PRIYOPET_RELEASE_PROFILE;
  const scheduled = action === 'schedule-local';
  const localOnly = scheduled || action === 'capture-local';
  const independent = localOnly ? undefined : z.object({
    PRIYOPET_BACKUP_S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{2,61}$/),
    PRIYOPET_BACKUP_S3_REGION: z.string().regex(/^[a-z0-9-]+$/),
  }).parse(environment);
  const config = parseNeonUrl(settings.PRIYOPET_NEON_BACKUP_URL, 'backup', profile);
  if ((!localOnly && action !== 'backup') || settings.PRIYOPET_BACKUP_APPROVED !== profile || config.host !== settings.PRIYOPET_NEON_BACKUP_HOST ||
      (independent && !independent.PRIYOPET_BACKUP_S3_BUCKET.endsWith('-' + profile + '-backup'))) throw new Error('Backup target approval did not match');
  const directory=await realpath(settings.PRIYOPET_BACKUP_DIRECTORY);
  if (localOnly) {
    const expected=await realpath(resolve('postgres.local','neon-'+profile));
    const child=relative(expected,directory);
    if (isAbsolute(child)||child==='..'||child.startsWith('..'+sep)) throw new Error('Use the protected local release folder');
  }
  const client = new pg.Client(config);
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const identity = await client.query<{ ok: boolean }>(`SELECT current_database()=$1 AND current_user=$2
      AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE (left(n.nspname,9)='priyopet_' OR n.nspname IN ('priyopet','drizzle'))
        AND pg_has_role(n.nspowner,'MEMBER'))
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE (left(n.nspname,9)='priyopet_' OR n.nspname IN ('priyopet','drizzle')) AND c.relkind IN ('r','p','v','m','f')
        AND (has_table_privilege(c.oid,'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
          OR has_any_column_privilege(c.oid,'INSERT, UPDATE')))
      AND (SELECT count(*)=1 AND bool_and(profile=$3) FROM priyopet_environment.release_identity) AS ok
      FROM pg_roles r WHERE r.rolname=current_user`, [config.database,config.user,profile]);
    if (!identity.rows[0]?.ok) throw new Error('Backup reader or database profile did not match');
    if(settings.PRIYOPET_BACKUP_FENCED_ONLY==='1'){
      const {rows:[writer]}=await client.query<{fenced:boolean}>(`SELECT NOT rolcanlogin
        AND NOT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND usename=rolname) AS fenced
        FROM pg_roles WHERE rolname='priyopet_release_runtime'`);
      if(profile!=='production'||!writer?.fenced)throw new Error('This backup task is limited to the fenced production candidate');
    }
    if (scheduled) {
      const {rows:[clock]} = await client.query<{ locked: boolean; captured_at: Date }>(
        'SELECT pg_try_advisory_xact_lock(30901, 48) AS locked, transaction_timestamp() AS captured_at');
      if (!clock.locked || await hasDailyArchive(directory, profile, clock.captured_at)) {
        await client.query('ROLLBACK');
        console.info(JSON.stringify({ profile, status: clock.locked ? 'already-captured' : 'capture-in-progress', independentCopy: false }));
        return;
      }
    }
    const {rows:[watermark]} = await client.query<{ snapshot: string; captured_at: Date }>(
      'SELECT pg_export_snapshot() AS snapshot,transaction_timestamp() AS captured_at');
    const privateFiles = await describePrivateFiles(client);
    const work = await mkdtemp(join(directory,'priyopet-'));
    const archive = join(work,'database.dump.age');
    const dumpExecutable = await realpath(settings.PRIYOPET_BACKUP_PG_DUMP);
    const encryptionExecutable = await realpath(settings.PRIYOPET_BACKUP_AGE);
    const processKeys = new Set(['SYSTEMROOT','WINDIR','TEMP','TMP','PATH','LANG','LD_LIBRARY_PATH']);
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key])=>processKeys.has(key.toUpperCase())));
    const roots=join(work,'tls-roots.pem');
    await writeFile(roots,rootCertificates.join('\n')+'\n',{flag:'wx',mode:0o600});
    const encrypted = spawn(encryptionExecutable,['--encrypt','--recipient',settings.PRIYOPET_BACKUP_AGE_RECIPIENT,'--output',archive],
      {windowsHide:true,stdio:['pipe','ignore','ignore'],env:clean});
    const dump = spawn(dumpExecutable,['--host',config.host,'--username',config.user,'--dbname',config.database,'--no-password',
      '--format=custom','--no-owner','--no-privileges','--snapshot='+watermark.snapshot,
      '--schema=priyopet_*','--schema=priyopet','--schema=drizzle'],
    {windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...clean,PGPASSWORD:config.password,
      PGPORT:'5432',PGSSLMODE:'verify-full',PGSSLROOTCERT:roots,PGCONNECT_TIMEOUT:'10'}});
    let dumpDiagnostics='';
    dump.stderr.setEncoding('utf8').on('data',chunk=>{dumpDiagnostics=(dumpDiagnostics+chunk).slice(-8000);});
    const dumpFinished=successful(dump);
    const encryptionFinished=successful(encrypted);
    try {
      await Promise.all([dumpFinished,encryptionFinished,pipeline(dump.stdout, encrypted.stdin)]);
    } catch(error) {
      if(dump.exitCode===null)dump.kill();
      if(encrypted.exitCode===null)encrypted.kill();
      await Promise.allSettled([dumpFinished,encryptionFinished]);
      await unlink(archive).catch(() => undefined);
      const reason=[['certificate verify failed','TLS verification'],['permission denied','reader permissions'],
        ['invalid snapshot','snapshot validation'],['server version','server/client version'],['timeout','network timeout']]
        .find(([match])=>dumpDiagnostics.toLowerCase().includes(match))?.[1];
      if(reason) console.error('PostgreSQL archive diagnostic: '+reason);
      throw error;
    } finally {
      await unlink(roots).catch(() => undefined);
    }
    const bytes = (await stat(archive)).size;
    if (!bytes || bytes > 5_000_000_000) throw new Error('Archive requires a separately reviewed multipart backup');
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    const checksum = hash.digest('base64');
    if (!independent) {
      const manifest={ profile,archive:'database.dump.age',bytes,sha256:Buffer.from(checksum,'base64').toString('hex'),
        capturedAt:watermark.captured_at.toISOString(),privateFiles,independentCopy:false };
      await writeFile(join(work,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
      await client.query('COMMIT');
      console.info(JSON.stringify(manifest));
      return;
    }
    await client.query('COMMIT');
    const storage = new S3Client({region:independent.PRIYOPET_BACKUP_S3_REGION,maxAttempts:1});
    const base = { Bucket:independent.PRIYOPET_BACKUP_S3_BUCKET };
    const key = 'postgres/' + new Date().toISOString().replaceAll(':','-') + '-' + watermark.snapshot + '.dump.age';
    try {
      await storage.send(new PutObjectCommand({...base,Key:key,Body:createReadStream(archive),ContentLength:bytes,
        ContentType:'application/octet-stream',ChecksumSHA256:checksum,IfNoneMatch:'*',ServerSideEncryption:'AES256'}));
      const copy = await storage.send(new HeadObjectCommand({...base,Key:key,ChecksumMode:'ENABLED'}));
      if(copy.ContentLength!==bytes||copy.ChecksumSHA256!==checksum)throw new Error('Independent copy failed verification');
      const manifest = {profile, archive:key,bytes,sha256:Buffer.from(checksum,'base64').toString('hex'),
        capturedAt:watermark.captured_at.toISOString(),privateFiles,verified:true};
      await storage.send(new PutObjectCommand({...base,Key:key+'.manifest.json',Body:JSON.stringify(manifest),
        ContentType:'application/json',IfNoneMatch:'*',ServerSideEncryption:'AES256'}));
      console.info(JSON.stringify(manifest));
    } finally {
      storage.destroy();
    }
  } finally {
    await client.end();
  }
}

void main().catch(() => {
  console.error('Neon backup stopped. Check the approved read-only target, archive clients and independent storage.');
  process.exitCode = 1;
});

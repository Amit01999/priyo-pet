import { execFile } from 'node:child_process';
import { realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';
import { promisify } from 'node:util';
import pg, { type Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import { parseNeonUrl } from '../src/db/postgres/application/neonConfig.js';
import { latestWorkspaceMigration } from '../src/db/postgres/workspaceMigrations.js';
import { convertAtlas, inspectAtlasExceptions, type AtlasData } from './atlas-conversion.js';
import { writeAtlasDispositionEvidence } from './atlas-dispositions.js';
import { approvedAtlasB2Map } from './atlas-b2-images.js';

const exec = promisify(execFile);
const projectId = 'gentle-pond-04205540';
const branchId = 'br-dark-sunset-bnlshru0';
const checksum = /^[a-f0-9]{64}$/;
const releasePoolLimit = 4;
const head = z.object({ endpoints:z.array(z.object({ project_id:z.string().optional(), branch_id:z.string(), host:z.string(), type:z.string() })) });

type MigrationProof = { archiveSha256:string; sourceFingerprint:string; contentSha256:string; sourceKind?:'archive'|'frozen-direct'|'point-in-time'|'bson-export' };
type ArchiveInput = MigrationProof & { resultDirectory:string; data:AtlasData; present:ReadonlySet<string>; verifySource:()=>Promise<void>;
  validateSnapshotResult?:(result:Awaited<ReturnType<typeof convertAtlas>>)=>Promise<void> };

async function verifyTarget(client: PoolClient, connection: { database:string; user:string }, requireTls: boolean, requireLatest=true) {
  // Neon terminates the client TLS session at its proxy. pg_stat_ssl describes the proxy-to-database hop.
  const stream=(client as unknown as {connection?:{stream?:unknown}}).connection?.stream;
  if(requireTls&&(!(stream instanceof TLSSocket)||!stream.encrypted||!stream.authorized))
    throw new Error('Production migration connection requires verified TLS');
  const {rows:[identity]}=await client.query<{ ok:boolean }>(`SELECT current_database()=$1 AND current_user=$2
    AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS(SELECT 1 FROM pg_roles elevated WHERE elevated.rolname='neon_superuser' AND pg_has_role(elevated.oid,'MEMBER'))
    AND (SELECT count(*)=1 AND bool_and(profile='production') FROM priyopet_environment.release_identity)
    AND (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_trgm','btree_gist'))=2
    AND EXISTS(SELECT FROM priyopet_workspace.schema_versions WHERE name=$3) AS ok
    FROM pg_roles r WHERE r.rolname=current_user`,[connection.database,connection.user,
    requireLatest?latestWorkspaceMigration:'0036_customer_locale.sql']);
  if(!identity?.ok)throw new Error('Production migration database identity or schema is not ready');
}

async function requireNoApplicationWriter(client:PoolClient) {
  const {rows:[fence]}=await client.query<{ ready:boolean }>(`SELECT NOT rolcanlogin
    AND NOT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND usename='priyopet_release_runtime') AS ready
    FROM pg_roles WHERE rolname='priyopet_release_runtime'`);
  if(!fence?.ready)throw new Error('Production runtime login or existing writer connections remain enabled');
}

async function checkpoint(client: PoolClient, proof:MigrationProof,mediaHash:string|null) {
  await client.query('BEGIN');
  try{
    await client.query(`CREATE SCHEMA IF NOT EXISTS priyopet_atlas_migration;
      CREATE TABLE IF NOT EXISTS priyopet_atlas_migration.checkpoint (
        singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), archive_sha256 text NOT NULL,
        source_fingerprint text NOT NULL, content_sha256 text NOT NULL,
        status text NOT NULL CHECK(status IN ('converting','review','ready')),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      ); ALTER TABLE priyopet_atlas_migration.checkpoint ADD COLUMN IF NOT EXISTS media_sha256 text;
      ALTER TABLE priyopet_atlas_migration.checkpoint ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT 'archive'
        CHECK(source_kind IN ('archive','frozen-direct','point-in-time','bson-export'));
      REVOKE ALL ON SCHEMA priyopet_atlas_migration FROM PUBLIC;
      GRANT USAGE ON SCHEMA priyopet_atlas_migration TO priyopet_release_backup;
      GRANT SELECT ON priyopet_atlas_migration.checkpoint TO priyopet_release_backup;`);
    const sourceKind=proof.sourceKind??'archive';
    if(sourceKind==='point-in-time'||sourceKind==='bson-export')await client.query(`ALTER TABLE priyopet_atlas_migration.checkpoint
      DROP CONSTRAINT IF EXISTS checkpoint_source_kind_check,
      ADD CONSTRAINT checkpoint_source_kind_check CHECK(source_kind IN ('archive','frozen-direct','point-in-time','bson-export'))`);
    const {rows:[previous]}=await client.query<{archive_sha256:string;source_fingerprint:string;content_sha256:string;media_sha256:string|null;source_kind:string}>(
      'SELECT archive_sha256,source_fingerprint,content_sha256,media_sha256,source_kind FROM priyopet_atlas_migration.checkpoint WHERE singleton FOR UPDATE');
    if(previous){
      if(previous.archive_sha256!==proof.archiveSha256||previous.source_fingerprint!==proof.sourceFingerprint||
        previous.content_sha256!==proof.contentSha256||previous.media_sha256!==mediaHash||previous.source_kind!==sourceKind)
        throw new Error('PostgreSQL is bound to different migration evidence');
      await client.query("UPDATE priyopet_atlas_migration.checkpoint SET status='converting',updated_at=clock_timestamp() WHERE singleton");
    } else {
      const {rows:[existing]}=await client.query<{ populated:boolean }>(`SELECT
        EXISTS(SELECT FROM priyopet_identity.accounts) OR EXISTS(SELECT FROM priyopet_commerce.products)
        OR EXISTS(SELECT FROM priyopet_sales.orders) OR EXISTS(SELECT FROM priyopet_campaign.campaigns)
        OR EXISTS(SELECT FROM priyopet_workspace.clients) OR EXISTS(SELECT FROM priyopet_workspace.message_jobs)
        OR EXISTS(SELECT FROM priyopet_workspace.invoices) AS populated`);
      if(existing.populated) throw new Error('Unbound production migration target already contains application records');
      await client.query(`INSERT INTO priyopet_atlas_migration.checkpoint(archive_sha256,source_fingerprint,content_sha256,status,media_sha256,source_kind)
        VALUES($1,$2,$3,'converting',$4,$5)`,[proof.archiveSha256,proof.sourceFingerprint,proof.contentSha256,mediaHash,sourceKind]);
    }
    await client.query('COMMIT');
    return Boolean(previous);
  } catch(error) { await client.query('ROLLBACK'); throw error; }
}

export async function runAtlasMigration(pool:Pool, connection:{database:string;user:string}, input:ArchiveInput,
  options:{apply:boolean;requireTls:boolean}) {
  if(![input.archiveSha256,input.sourceFingerprint,input.contentSha256].every(value=>checksum.test(value)))
    throw new Error('Migration evidence is incomplete');
  const snapshot=input.sourceKind==='point-in-time'||input.sourceKind==='bson-export';
  const approval=input.sourceKind==='bson-export'?process.env.PRIYOPET_ATLAS_EXPORT_IMPORT_APPROVED_SHA256:
    process.env.PRIYOPET_ATLAS_SNAPSHOT_IMPORT_APPROVED_SHA256;
  if(snapshot&&(!options.apply||!options.requireTls||!input.validateSnapshotResult||approval!==input.archiveSha256))
    throw new Error('Atlas snapshot import requires explicit approval matching the exact reviewed digest');
  const media=snapshot?undefined:await approvedAtlasB2Map(input.archiveSha256,input.data);
  const client=await pool.connect();
  let lockConnectionLost=false;
  let pingInFlight=false;
  let heartbeat:ReturnType<typeof setInterval>|undefined;
  const markConnectionLost=()=>{lockConnectionLost=true;};
  const requireImportLock=()=>{
    if(lockConnectionLost)throw new Error('Production migration lock connection dropped. Recheck the checkpoint before retrying');
  };
  client.on('error',markConnectionLost);
  try{
    await verifyTarget(client,connection,options.requireTls,options.apply);
    await requireNoApplicationWriter(client);
    if(!options.apply){
      const reasons=inspectAtlasExceptions(input.data).counts;
      return {dryRun:true,target:connection.database,sourceCollections:input.present.size,exceptions:reasons,mappedImages:media?.plan.images.length??0};
    }
    const {rows:[lock]}=await client.query<{ locked:boolean }>('SELECT pg_try_advisory_lock(30993,1) AS locked');
    if(!lock.locked)throw new Error('Another production migration process holds the target lock');
    // The converter uses separate transactions. Keep the otherwise idle lock session alive at the proxy.
    heartbeat=setInterval(()=>{
      if(pingInFlight||lockConnectionLost)return;
      pingInFlight=true;
      void client.query('SELECT 1').catch(markConnectionLost).finally(()=>{pingInFlight=false;});
    },8_000);
    heartbeat.unref();
    await requireNoApplicationWriter(client);
    await input.verifySource();
    requireImportLock();
    const resumed=await checkpoint(client,input,media?.hash??null);
    const result=await convertAtlas(pool,input.data,input.present,media?.plan);
    requireImportLock();
    await writeAtlasDispositionEvidence(input.resultDirectory,input.archiveSha256,result.review);
    const reportPath=join(input.resultDirectory,'production-migration-review.json');
    await writeFile(reportPath,JSON.stringify({ ...result.report,review:result.review },null,2),{flag:'wx',mode:0o600});
    if(snapshot)await input.validateSnapshotResult!(result);
    await input.verifySource();
    requireImportLock();
    await requireNoApplicationWriter(client);
    const ready=snapshot||!result.blocked;
    await client.query(`UPDATE priyopet_atlas_migration.checkpoint SET status=$1,updated_at=clock_timestamp() WHERE singleton`,
      [ready?'ready':'review']);
    return {dryRun:false,resumed,outcome:ready?'ready':'review',report:result.report};
  } finally {
    if(heartbeat)clearInterval(heartbeat);
    client.release(true);
    client.off('error',markConnectionLost);
  }
}

export async function openNeonProductionMigration(env=process.env) {
  const connection=parseNeonUrl(env.PRIYOPET_RELEASE_MIGRATOR_URL??'','migration','production');
  if(connection.host!==env.PRIYOPET_NEON_MIGRATION_HOST||env.PRIYOPET_NEON_CUTOVER_PROJECT!==projectId||env.PRIYOPET_NEON_CUTOVER_BRANCH!==branchId)
    throw new Error('Neon cutover project does not match the approved production identity');
  const path=await realpath(env.PRIYOPET_NEON_CLI_ENTRYPOINT??'');
  const {stdout}=await exec(process.execPath,[path,'api',`/projects/${projectId}/endpoints`,'--method','GET'],
    { windowsHide:true,timeout:30_000,maxBuffer:1_000_000 });
  const { endpoints }=head.parse(JSON.parse(stdout));
  if(!endpoints.some(endpoint=>endpoint.host===connection.host&&endpoint.branch_id===branchId&&endpoint.type==='read_write'&&
    (endpoint.project_id===undefined||endpoint.project_id===projectId))) throw new Error('Neon direct endpoint is not on the approved branch');
  const pool=new pg.Pool({...connection,max:releasePoolLimit,keepAlive:true,keepAliveInitialDelayMillis:10_000,
    connectionTimeoutMillis:10_000,application_name:'priyopet-guarded-atlas-cutover'});
  pool.on('error',()=>console.error('An idle Neon migration connection closed'));
  return {pool,connection};
}

export async function inspectNeonProductionMigration(env=process.env) {
  const target=await openNeonProductionMigration(env);
  try{
    const client=await target.pool.connect();
    try{
      await client.query('BEGIN READ ONLY');
      await verifyTarget(client,target.connection,true,false);
      const role=await client.query<{rolcanlogin:boolean}>("SELECT rolcanlogin FROM pg_roles WHERE rolname='priyopet_release_runtime'");
      const {rows:[schema]}=await client.query<{ready:boolean;latest:string}>('SELECT EXISTS(SELECT FROM priyopet_workspace.schema_versions WHERE name=$1) AS ready,(SELECT name FROM priyopet_workspace.schema_versions ORDER BY name DESC LIMIT 1) AS latest',[latestWorkspaceMigration]);
      await client.query('COMMIT');
      return {project:projectId,branch:branchId,database:target.connection.database,schemaReady:schema.ready,
        appliedWorkspace:schema.latest,requiredWorkspace:latestWorkspaceMigration,
        runtimeLoginEnabled:role.rows[0]?.rolcanlogin??null};
    } finally {client.release(true);}
  } finally {await target.pool.end();}
}

import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PoolClient } from 'pg';
import { captureDirectSource, directApproval, parseDirectManifest, verifyDirectSource } from './atlas-direct-source.js';
import { atlasSourceDatabase, sourceConnection } from './atlas-source-connection.js';
import { requireAtlasFence } from './atlas-writer-fence.js';
import { approvedAtlasB2Map, atlasImageReferences, copyAtlasB2Images } from './atlas-b2-images.js';
import { convertAtlas, inspectAtlasExceptions } from './atlas-conversion.js';
import { inspectNeonProductionMigration, openNeonProductionMigration, runAtlasMigration } from './atlas-hosted-migration.js';
import { writeAtlasDispositionEvidence } from './atlas-dispositions.js';
import { openPostgres } from '../src/db/postgres/client.js';
import { readPostgresConfig } from '../src/db/postgres/config.js';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { latestWorkspaceMigration, migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';

const folderName=/^direct-[a-zA-Z0-9]{6}$/;
const businessTables=['priyopet_identity.accounts','priyopet_commerce.products','priyopet_sales.orders',
  'priyopet_campaign.campaigns','priyopet_workspace.clients','priyopet_workspace.invoices','priyopet_workspace.message_jobs'];

async function emptyRehearsalTarget<T>(work:(target:Awaited<ReturnType<typeof openPostgres>>,lock:PoolClient)=>Promise<T>) {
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

async function protectedRoot() {
  const parent=await realpath(resolve('postgres.local'));
  const root=await realpath(join(parent,'atlas-round93'));
  if(dirname(root)!==parent) throw new Error('Use the protected Atlas rehearsal location');
  return root;
}

async function reviewedSource(root:string,name:string|undefined) {
  if(!name||!folderName.test(name))throw new Error('Select a frozen-source review directory');
  const folder=await realpath(join(root,name));
  if(dirname(folder)!==root)throw new Error('Frozen-source review directory is outside the protected location');
  const file=join(folder,'source-digest.json');
  if(await realpath(file)!==file)throw new Error('Unexpected frozen-source review file');
  const manifest=parseDirectManifest(JSON.parse(await readFile(file,'utf8')));
  return {folder,manifest};
}

async function main() {
  const [action='describe',name,mode,...rest]=process.argv.slice(2);
  if(action==='describe'&&!name){
    console.info(JSON.stringify({directMigration:true,writesSource:false,createsDataArchive:false,
      prerequisites:['approved Atlas maintenance and independent writer review','frozen-source digest','exact Neon target approval'],
      commands:['prepare-rehearsal','preflight','capture','media <review>','media <review> --copy','rehearse <review>','migrate <review>','migrate <review> --apply']}));
    return;
  }
  if(action==='prepare-rehearsal'&&!name){
    await emptyRehearsalTarget(async target=>{
      await migrate(target.db,{migrationsFolder:fileURLToPath(new URL('../drizzle/',import.meta.url))});
      await migrateIdentity(target.pool);
      await migrateCommerce(target.pool);
      await migrateSales(target.pool);
      await migrateCampaign(target.pool);
      await migrateWorkspace(target.pool);
    });
    console.info(JSON.stringify({target:'isolated loopback rehearsal',workspace:latestWorkspaceMigration}));
    return;
  }
  if(action==='preflight'&&!name){
    console.info(JSON.stringify(await inspectNeonProductionMigration()));
    return;
  }
  if(rest.length||!(action==='capture'&&!name&&!mode||action==='media'&&(!mode||mode==='--copy')||
    action==='rehearse'&&!mode||action==='migrate'&&(!mode||mode==='--apply')))throw new Error('Select a supported direct migration action');
  if(process.env.PRIYOPET_ATLAS_READ_APPROVED!==atlasSourceDatabase)
    throw new Error('Explicit source rehearsal approval is required');
  const root=await protectedRoot();
  const reviewed=action==='capture'?undefined:await reviewedSource(root,name);
  const apply=action==='migrate'&&mode==='--apply';
  if(apply)directApproval(reviewed!.manifest,process.env.PRIYOPET_ATLAS_DIRECT_CUTOVER_APPROVED_SHA256);
  if(action==='rehearse')directApproval(reviewed!.manifest,process.env.PRIYOPET_ATLAS_DIRECT_REHEARSAL_APPROVED_SHA256);
  if(action==='media'&&mode==='--copy'&&reviewed!.manifest.approvedDigest!==process.env.PRIYOPET_ATLAS_DIRECT_MEDIA_APPROVED_SHA256)
    throw new Error('Media copy requires the approved frozen-source digest');
  const {client,uri}=await sourceConnection();
  try {
    const fence=()=>requireAtlasFence(uri);
    await fence();
    await client.connect();
    const db=client.db(atlasSourceDatabase);
    const source=await captureDirectSource(db,fence);
    if(reviewed&&source.manifest.approvedDigest!==reviewed.manifest.approvedDigest)
      throw new Error('Frozen Atlas content changed after review');
    const manifest=reviewed?.manifest??source.manifest;
    const verifySource=()=>verifyDirectSource(db,fence,manifest);
    if(action==='capture'){
      const folder=await mkdtemp(join(root,'direct-'));
      const exceptions=inspectAtlasExceptions(source.data);
      await writeFile(join(folder,'source-digest.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
      await writeFile(join(folder,'source-exception-review.json'),JSON.stringify(exceptions,null,2),{flag:'wx',mode:0o600});
      console.info(JSON.stringify({review:basename(folder),digest:manifest.approvedDigest,collections:manifest.inventory,
        exceptions:exceptions.counts,requiresIsolatedTargetReconciliation:true}));
      return;
    }
    if(action==='media'){
      // The same approved digest is later bound to the map and target checkpoint.
      const result=await copyAtlasB2Images(source.data,manifest.approvedDigest,reviewed!.folder,mode==='--copy');
      await verifySource();
      console.info(JSON.stringify({digest:manifest.approvedDigest,...result}));
      return;
    }
    const mediaReview=process.env.PRIYOPET_ATLAS_B2_REVIEW;
    const mediaDigest=process.env.PRIYOPET_ATLAS_B2_MAP_SHA256;
    if((apply||action==='rehearse')&&atlasImageReferences(source.data).size>0&&(!mediaReview||!mediaDigest))
      throw new Error('An accepted digest-bound B2 map or empty reviewed map is required');
    if(mediaReview&&mediaReview!==basename(reviewed!.folder))
      throw new Error('The media map must be stored with the approved frozen-source review');
    if(action==='rehearse'){
      await emptyRehearsalTarget(async (target,lock)=>{
        const {rows:[version]}=await lock.query('SELECT name FROM priyopet_workspace.schema_versions ORDER BY name DESC LIMIT 1');
        if(version?.name!==latestWorkspaceMigration)throw new Error('Run prepare-rehearsal for the selected isolated test target');
        const media=await approvedAtlasB2Map(manifest.approvedDigest,source.data);
        await verifySource();
        const result=await convertAtlas(target.pool,source.data,source.present,media?.plan);
        await verifySource();
        const report=result.report;
        const integrityMatched=report.replayStable&&report.preservedHashes===report.sourceAccounts&&
          [report.financialDifferences,report.salesAggregateDifferences,report.orderLineDifferences,report.campaignDifferences,
            report.stockSourceDifferences,report.stockJournalDifferences,report.passwordHashDifferences,report.unclassifiedCollections,
            report.converted.sessions,report.converted.message_jobs].every(count=>count===0);
        const proof={digest:manifest.approvedDigest,workspace:latestWorkspaceMigration,media:media?.hash??null,integrityMatched,
          disposition:result.blocked?'review':'ready',report};
        await writeAtlasDispositionEvidence(reviewed!.folder,manifest.approvedDigest,result.review);
        await writeFile(join(reviewed!.folder,'direct-rehearsal.json'),JSON.stringify(proof,null,2),{flag:'wx',mode:0o600});
        console.info(JSON.stringify(proof));
        if(!integrityMatched||result.blocked)process.exitCode=2;
      });
      return;
    }
    if(apply){
      const file=join(reviewed!.folder,'direct-rehearsal.json');
      if(await realpath(file)!==file)throw new Error('Unexpected rehearsal evidence location');
      const proof=JSON.parse(await readFile(file,'utf8')) as {digest?:string;workspace?:string;media?:string|null;integrityMatched?:boolean};
      if(proof.digest!==manifest.approvedDigest||proof.workspace!==latestWorkspaceMigration||
        proof.media!==(mediaDigest??null)||proof.integrityMatched!==true)
        throw new Error('The final import requires matching isolated reconciliation evidence');
    }
    const target=await openNeonProductionMigration();
    try{
      const resultDirectory=apply?await mkdtemp(join(root,'direct-run-')):reviewed!.folder;
      const result=await runAtlasMigration(target.pool,target.connection,{archiveSha256:manifest.approvedDigest,sourceKind:'frozen-direct',
        sourceFingerprint:manifest.sourceFingerprint,contentSha256:manifest.contentSha256,resultDirectory,
        data:source.data,present:source.present,verifySource},{apply,requireTls:true});
      if(result.dryRun)await verifySource();
      console.info(JSON.stringify({digest:manifest.approvedDigest,resultDirectory:basename(resultDirectory),...result}));
      if(!result.dryRun&&result.outcome!=='ready')process.exitCode=2;
    }finally{await target.pool.end();}
  }finally{await client.close();}
}

void main().catch((error:unknown)=>{
  const message=error instanceof Error?error.message:'';
  const safe=/^(?:Select a (?:frozen-source|supported direct|fresh dedicated loopback)|Explicit (?:approval|source rehearsal)|Use the protected|Unexpected frozen-source|Media copy requires|Frozen Atlas|Frozen-source|Unclassified Atlas|Expected PriyoPet|Direct source exceeds|An accepted digest-bound|The media map must|PostgreSQL is bound|Production (?:runtime login|migration database)|Atlas still has write-capable|Manual Atlas review|The isolated rehearsal target|Run prepare-rehearsal)/.test(message);
  console.error(safe?message:'Direct Atlas migration stopped. Verify the approved freeze, reviewed evidence and target identity.');
  process.exitCode=1;
});

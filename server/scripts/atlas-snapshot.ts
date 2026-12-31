import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { captureSnapshotSource, parseSnapshotManifest, verifySnapshotSource } from './atlas-direct-source.js';
import { convertAtlas, inspectAtlasExceptions } from './atlas-conversion.js';
import { recordAtlasDispositions, verifyRecordedAtlasDispositions, writeAtlasDispositionEvidence } from './atlas-dispositions.js';
import { openNeonProductionMigration, runAtlasMigration } from './atlas-hosted-migration.js';
import { emptyRehearsalTarget, prepareRehearsalTarget, protectedAtlasRoot, requireRehearsalSchema } from './atlas-rehearsal-target.js';
import { openSnapshotSource } from './atlas-snapshot-connection.js';
import { checkSnapshotReconciliation } from './atlas-snapshot-reconciliation.js';
import { latestWorkspaceMigration } from '../src/db/postgres/workspaceMigrations.js';

const destination={project:'gentle-pond-04205540',branch:'br-dark-sunset-bnlshru0',database:'priyopet_production'};
const reviewName=/^snapshot-[A-Za-z0-9]{6}$/;

async function writeEvidence(folder:string,name:string,value:unknown) {
  await writeFile(join(folder,name),JSON.stringify(value,null,2),{flag:'wx',mode:0o600});
}

async function readEvidence(folder:string,name:string) {
  const file=join(folder,name);
  if(await realpath(file)!==file)throw new Error('Atlas snapshot evidence is outside the selected review directory');
  return JSON.parse(await readFile(file,'utf8')) as unknown;
}

type Reconciliation=Awaited<ReturnType<typeof checkSnapshotReconciliation>>;

async function approvedReview(root:string,name:string) {
  if(!reviewName.test(name))throw new Error('Select a completed Atlas snapshot review directory');
  const folder=await realpath(join(root,name));
  if(dirname(folder)!==root)throw new Error('Atlas snapshot evidence is outside the protected review directory');
  const manifest=parseSnapshotManifest(await readEvidence(folder,'source-digest.json'));
  if(process.env.PRIYOPET_ATLAS_SNAPSHOT_IMPORT_APPROVED_SHA256!==manifest.approvedDigest)
    throw new Error('Atlas snapshot import requires explicit approval matching the exact reviewed digest');
  const proof=await readEvidence(folder,'snapshot-rehearsal.json') as {digest:string;workspace:string;destination:unknown;reconciliation:Reconciliation};
  if(proof.digest!==manifest.approvedDigest||proof.workspace!==latestWorkspaceMigration||
      !isDeepStrictEqual(proof.destination,destination)||proof.reconciliation?.integrityMatched!==true||
      !['ready','retained-exceptions'].includes(proof.reconciliation?.outcome))
    throw new Error('Atlas snapshot import requires passing reconciliation for this digest and destination');
  await verifyRecordedAtlasDispositions(folder,manifest.approvedDigest);
  return {manifest,reconciliation:proof.reconciliation};
}

async function main() {
  const [action='describe',name,flag,...rest]=process.argv.slice(2);
  if(action==='describe'&&!name){
    console.info(JSON.stringify({mode:'point-in-time',database:'priyopet',requiresDedicatedReader:true,
      writesSource:false,createsDataArchive:false,copiesMedia:false,destination,
      commands:['prepare-rehearsal','rehearse','record-dispositions <snapshot-review>', 'import <snapshot-review> --apply']}));
    return;
  }
  if(action==='prepare-rehearsal'&&!name){
    await prepareRehearsalTarget();
    console.info(JSON.stringify({target:'isolated loopback rehearsal',workspace:latestWorkspaceMigration}));
    return;
  }
  if(action==='record-dispositions'&&name&&reviewName.test(name)&&!flag){
    console.info(JSON.stringify(await recordAtlasDispositions(name)));
    return;
  }
  const importing=action==='import'&&name&&flag==='--apply'&&!rest.length;
  if(!importing&&!(action==='rehearse'&&!name))throw new Error('Select a supported Atlas snapshot action');
  const root=await protectedAtlasRoot();
  const reviewed=importing?await approvedReview(root,name):undefined;
  const {client,verifyReader}=await openSnapshotSource(root);
  try {
    if(!reviewed){
      await emptyRehearsalTarget(async (target,lock)=>{
        await requireRehearsalSchema(lock);
        const {data,present,manifest}=await captureSnapshotSource(client,verifyReader);
        const folder=await mkdtemp(join(root,'snapshot-'));
        await writeEvidence(folder,'source-digest.json',manifest);
        await writeEvidence(folder,'source-exception-review.json',inspectAtlasExceptions(data));
        const result=await convertAtlas(target.pool,data,present);
        const reconciliation=await checkSnapshotReconciliation(target.pool,data,result);
        await verifySnapshotSource(client,verifyReader,manifest);
        await writeAtlasDispositionEvidence(folder,manifest.approvedDigest,result.review);
        const proof={digest:manifest.approvedDigest,workspace:latestWorkspaceMigration,destination,reconciliation};
        await writeEvidence(folder,'snapshot-rehearsal.json',proof);
        console.info(JSON.stringify({review:basename(folder),...proof}));
        if(reconciliation.outcome==='review')process.exitCode=2;
      });
      return;
    }
    const {manifest}=reviewed;
    const source=await captureSnapshotSource(client,verifyReader);
    if(source.manifest.approvedDigest!==manifest.approvedDigest)
      throw new Error('Atlas snapshot content or source identity changed after rehearsal');
    const target=await openNeonProductionMigration();
    try{
      const resultFolder=await mkdtemp(join(root,'snapshot-run-'));
      const result=await runAtlasMigration(target.pool,target.connection,{archiveSha256:manifest.approvedDigest,
        sourceKind:'point-in-time',sourceFingerprint:manifest.sourceFingerprint,contentSha256:manifest.contentSha256,
        resultDirectory:resultFolder,data:source.data,present:source.present,
        verifySource:()=>verifySnapshotSource(client,verifyReader,manifest),
        validateSnapshotResult:async converted=>{
          const current=await checkSnapshotReconciliation(target.pool,source.data,converted);
          const {report:before,...expected}=reviewed.reconciliation;
          const {report:after,...actual}=current;
          if(!isDeepStrictEqual(expected,actual)||!isDeepStrictEqual(before.financialTotals,after.financialTotals))
            throw new Error('Atlas snapshot production reconciliation differs from the approved rehearsal');
          await writeEvidence(resultFolder,'snapshot-reconciliation.json',current);
        },
      },{apply:true,requireTls:true});
      console.info(JSON.stringify({review:basename(resultFolder),digest:manifest.approvedDigest,destination,...result}));
    }finally{await target.pool.end();}
  }finally{await client.close();}
}

void main().catch((error:unknown)=>{
  const message=error instanceof Error?error.message:'';
  const safe=/^(?:Atlas snapshot (?:credential|extraction|reads|collection|content|source|digest|import|evidence|production)|Select a (?:supported Atlas snapshot|completed Atlas snapshot|fresh dedicated loopback)|The isolated rehearsal target|Run prepare-rehearsal|Expected PriyoPet|Unclassified Atlas|Direct source exceeds|Production (?:migration database|runtime login))/.test(message);
  console.error(safe?message:'Atlas snapshot copy stopped. Verify connection, point-in-time support, or restricted reconciliation evidence.');
  process.exitCode=1;
});

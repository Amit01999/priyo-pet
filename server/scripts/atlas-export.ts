import { realpath, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { convertAtlas, inspectAtlasExceptions } from './atlas-conversion.js';
import { recordAtlasDispositions, verifyRecordedAtlasDispositions, writeAtlasDispositionEvidence } from './atlas-dispositions.js';
import { exportReviewName, loadExportData, openAtlasExportSource, parseExportManifest, privateExportDirectory,
  readExportEvidence, writeExportEvidence } from './atlas-export-file.js';
import { retainExportExceptions } from './atlas-export-retention.js';
import { openNeonProductionMigration, runAtlasMigration } from './atlas-hosted-migration.js';
import { emptyRehearsalTarget, prepareRehearsalTarget, protectedAtlasRoot, requireRehearsalSchema } from './atlas-rehearsal-target.js';
import { checkSnapshotReconciliation } from './atlas-snapshot-reconciliation.js';
import { latestWorkspaceMigration } from '../src/db/postgres/workspaceMigrations.js';

const destination={project:'gentle-pond-04205540',branch:'br-dark-sunset-bnlshru0',database:'priyopet_production'};
type Reconciliation=Awaited<ReturnType<typeof checkSnapshotReconciliation>>;
type RetainedDocuments=Awaited<ReturnType<typeof retainExportExceptions>>;
type ExportProof={digest:string;workspace:string;destination:unknown;reconciliation:Reconciliation;retainedDocuments:RetainedDocuments};

async function readReview(root:string,name:string) {
  if(!exportReviewName.test(name))throw new Error('Select a valid Atlas export review');
  const folder=await realpath(join(root,name));
  if(dirname(folder)!==root)throw new Error('Atlas export review is outside the protected directory');
  const manifest=parseExportManifest(JSON.parse((await readExportEvidence(folder,'source-digest.json')).toString('utf8')));
  return {folder,manifest};
}

async function approvedReview(root:string,name:string) {
  const {folder,manifest}=await readReview(root,name);
  if(manifest.approvedDigest!==process.env.PRIYOPET_ATLAS_EXPORT_IMPORT_APPROVED_SHA256)
    throw new Error('Atlas export production import requires approval for the exact reviewed digest');
  const proof=JSON.parse((await readExportEvidence(folder,'export-rehearsal-v2.json')).toString('utf8')) as ExportProof;
  if(proof.digest!==manifest.approvedDigest||proof.workspace!==latestWorkspaceMigration||!isDeepStrictEqual(proof.destination,destination)||
      !proof.retainedDocuments||proof.reconciliation?.integrityMatched!==true||!['ready','retained-exceptions'].includes(proof.reconciliation?.outcome))
    throw new Error('Atlas export production import requires successful rehearsal reconciliation');
  await verifyRecordedAtlasDispositions(folder,manifest.approvedDigest);
  return {folder,manifest,proof};
}

async function main() {
  const args=process.argv.slice(2);
  const [action='describe',name,flag]=args;
  if(action==='describe'&&!name){
    console.info(JSON.stringify({mode:'bson-export',database:'priyopet',credential:'existing backend environment',
      writesSource:false,temporaryBson:true,destination,commands:['prepare-rehearsal','rehearse [export-review]','record-dispositions <export-review>','import <export-review> --apply']}));
    return;
  }
  if(action==='prepare-rehearsal'&&!name){
    await prepareRehearsalTarget();
    console.info(JSON.stringify({target:'isolated loopback rehearsal',workspace:latestWorkspaceMigration}));
    return;
  }
  if(action==='record-dispositions'&&name&&exportReviewName.test(name)&&args.length===2){
    console.info(JSON.stringify(await recordAtlasDispositions(name)));
    return;
  }
  const importing=action==='import'&&name&&flag==='--apply'&&args.length===3;
  if(!importing&&!(action==='rehearse'&&!flag))throw new Error('Select a supported Atlas export action');
  const root=await protectedAtlasRoot();
  const reviewed=importing?await approvedReview(root,name):undefined;
  const retry=action==='rehearse'&&name?await readReview(root,name):undefined;
  const source=await openAtlasExportSource();
  try{
    if(!reviewed){
      await emptyRehearsalTarget(async (target,lock)=>{
        await requireRehearsalSchema(lock);
        const {folder,manifest}=retry??await (async()=>{
          const {bson,manifest}=await source.capture();
          await source.verify(manifest);
          const folder=await privateExportDirectory(root);
          await writeFile(join(folder,'source.bson'),bson,{flag:'wx',mode:0o600});
          await writeExportEvidence(folder,'source-digest.json',manifest);
          return {folder,manifest};
        })();
        console.info(JSON.stringify({review:basename(folder),digest:manifest.approvedDigest,collections:manifest.inventory,views:manifest.views}));
        const {data,present,rawRecords}=await loadExportData(folder,manifest);
        if(!retry)await writeExportEvidence(folder,'source-exception-review.json',inspectAtlasExceptions(data));
        await source.verify(manifest);
        const result=await convertAtlas(target.pool,data,present);
        const reconciliation=await checkSnapshotReconciliation(target.pool,data,result);
        const retainedDocuments=reconciliation.outcome==='review'?{carts:0,orders:0,products:0}:
          await retainExportExceptions(target.pool,manifest.approvedDigest,result.review,rawRecords);
        if(reconciliation.outcome!=='review'&&!isDeepStrictEqual(retainedDocuments,
          await retainExportExceptions(target.pool,manifest.approvedDigest,result.review,rawRecords)))
          throw new Error('Atlas export retained exception replay changed');
        await source.verify(manifest);
        await writeAtlasDispositionEvidence(folder,manifest.approvedDigest,result.review,Boolean(retry));
        const proof={digest:manifest.approvedDigest,workspace:latestWorkspaceMigration,destination,reconciliation,retainedDocuments};
        await writeExportEvidence(folder,'export-rehearsal-v2.json',proof);
        console.info(JSON.stringify({review:basename(folder),...proof}));
        if(reconciliation.outcome==='review')process.exitCode=2;
      });
      return;
    }
    const {folder,manifest,proof}=reviewed;
    const {data,present,rawRecords}=await loadExportData(folder,manifest);
    await source.verify(manifest);
    const target=await openNeonProductionMigration();
    try{
      const resultFolder=await privateExportDirectory(root,'export-run-');
      const result=await runAtlasMigration(target.pool,target.connection,{archiveSha256:manifest.approvedDigest,
        sourceKind:'bson-export',sourceFingerprint:manifest.sourceFingerprint,contentSha256:manifest.contentSha256,
        resultDirectory:resultFolder,data,present,verifySource:()=>source.verify(manifest),
        validateSnapshotResult:async converted=>{
          const current=await checkSnapshotReconciliation(target.pool,data,converted);
          const {report:before,...expected}=proof.reconciliation;
          const {report:after,...actual}=current;
          if(!isDeepStrictEqual(expected,actual)||!isDeepStrictEqual(before.financialTotals,after.financialTotals))
            throw new Error('Atlas export production reconciliation differs from rehearsal');
          const retainedDocuments=await retainExportExceptions(target.pool,manifest.approvedDigest,converted.review,rawRecords);
          if(!isDeepStrictEqual(proof.retainedDocuments,retainedDocuments))
            throw new Error('Atlas export production retained documents differ from rehearsal');
          await writeExportEvidence(resultFolder,'export-reconciliation.json',{...current,retainedDocuments});
        },
      },{apply:true,requireTls:true});
      // Preserve the local evidence, then remove the raw temporary export after a successful import.
      let temporaryExportRemoved=false;
      if(!result.dryRun&&result.outcome==='ready'){
        temporaryExportRemoved=await unlink(join(folder,'source.bson')).then(()=>true,()=>false);
      }
      console.info(JSON.stringify({review:basename(resultFolder),digest:manifest.approvedDigest,destination,temporaryExportRemoved,...result}));
    }finally{await target.pool.end();}
  }finally{await source.close();}
}

void main().catch((error:unknown)=>{
  const message=error instanceof Error?error.message:'';
  const safe=/^(?:Atlas export (?:manifest|did not|requires|directory|file|inventory|BSON|production|source|review|retained|could not locate)|Atlas snapshot (?:credential|collection)|Select a (?:supported Atlas export|valid Atlas export|fresh dedicated loopback)|The isolated rehearsal target|Run prepare-rehearsal|Direct source exceeds|Production (?:migration database|runtime login))/.test(message);
  console.error(safe?message:'Atlas export stopped. Verify the source, private export directory and local reconciliation evidence.');
  process.exitCode=1;
});

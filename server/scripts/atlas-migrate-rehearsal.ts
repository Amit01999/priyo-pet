import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { mongo } from 'mongoose';
import { openPostgres } from '../src/db/postgres/client.js';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';
import { convertAtlas, readAtlasData } from './atlas-conversion.js';
import { writeAtlasDispositionEvidence } from './atlas-dispositions.js';
import { approvedAtlasB2Map } from './atlas-b2-images.js';

const dataset = 'priyopet_atlas_rehearsal';
async function main() {
  const [restore, mongoPortValue] = process.argv.slice(2);
  const mongoPort = Number(mongoPortValue);
  if (!/^restored-[a-zA-Z0-9]{6}$/.test(restore ?? '') || !Number.isInteger(mongoPort) || mongoPort < 55670 || mongoPort > 55689 ||
      !/^[a-f\d]{64}$/.test(process.env.PRIYOPET_ATLAS_REHEARSAL_APPROVED ?? '')) throw new Error('Select a verified archive rehearsal');
  const guardedRoot = await realpath(resolve('postgres.local', 'atlas-round93'));
  const restored = await realpath(join(guardedRoot, restore));
  if (dirname(restored) !== guardedRoot) throw new Error('Unexpected restored path');
  const backup = JSON.parse(await readFile(join(restored,'restore-verified.json'),'utf8'));
  if (!/^atlas-[a-zA-Z0-9]{6}$/.test(backup.snapshot ?? '') || !Array.isArray(backup.differences) || backup.differences.length)
    throw new Error('Restore does not reference a verified backup');
  const manifest = JSON.parse(await readFile(join(guardedRoot,backup.snapshot,'manifest.json'),'utf8'));
  if (manifest.sha256 !== process.env.PRIYOPET_ATLAS_REHEARSAL_APPROVED) throw new Error('Rehearsal digest does not match the source archive');
  if (manifest.contentSha256 && backup.sameContent !== true) throw new Error('Restore lacks matching Atlas content evidence');
  const url = new URL(process.env.POSTGRES_TEST_DATABASE_URL ?? '');
  if (Number(url.port) < 55437 || Number(url.port) > 55459) throw new Error('Use an independent local SQL rehearsal port');

  const source = new mongo.MongoClient(`mongodb://127.0.0.1:${mongoPort}`, {
    directConnection:true,retryWrites:false,serverSelectionTimeoutMS:5000,
  });
  const target = await openPostgres('test');
  try {
    const proof = await target.pool.query<{ digest:string }>('SELECT digest FROM priyopet_environment.atlas_rehearsal');
    if (proof.rowCount !== 1 || proof.rows[0].digest !== manifest.sha256) throw new Error('SQL rehearsal target does not match the archive');
    await source.connect();
    const options = await source.db('admin').command({ getCmdLineOpts: 1 });
    if (resolve(options.parsed?.storage?.dbPath ?? '') !== join(restored,'data') || options.parsed?.net?.bindIp !== '127.0.0.1')
      throw new Error('Unexpected source daemon for the restored archive');
    const {data,present}=await readAtlasData(source.db(dataset),backup.restored);
    const media=await approvedAtlasB2Map(manifest.sha256,data);

    await migrate(target.db,{ migrationsFolder:resolve('drizzle') });
    await migrateIdentity(target.pool);
    await migrateCommerce(target.pool);
    await migrateSales(target.pool);
    await migrateCampaign(target.pool);
    await migrateWorkspace(target.pool);
    const outcome=await convertAtlas(target.pool,data,present,media?.plan);
    await writeAtlasDispositionEvidence(restored,manifest.sha256,outcome.review);
    await writeFile(join(restored,'migration-reconciliation.json'),JSON.stringify({ ...outcome.report,review:outcome.review },null,2),{flag:'wx',mode:0o600});
    console.info(JSON.stringify(outcome.report));
    if(outcome.blocked) process.exitCode=2;
  } finally { await Promise.all([source.close(),target.close()]); }
}

void main().catch(error=>{
  const code=error?.cause?.code??error?.code;
  console.error(JSON.stringify({ message:'Isolated Atlas migration rehearsal stopped',code:typeof code==='string'&&/^[A-Z0-9_]+$/.test(code)?code:undefined }));
  process.exitCode=1;
});

import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { mongo } from 'mongoose';
import { inspectAtlasExceptions, readAtlasData } from './atlas-conversion.js';
import { inspectAtlasFence, requireAtlasFence } from './atlas-writer-fence.js';
import { inspectNeonProductionMigration, openNeonProductionMigration, runAtlasMigration } from './atlas-hosted-migration.js';
import { recordAtlasDispositions } from './atlas-dispositions.js';
import { copyAtlasB2Images } from './atlas-b2-images.js';

const sourceDatabase = 'priyopet';
const restoreDatabase = 'priyopet_atlas_rehearsal';
const essentialCollections = ['admins', 'appointments', 'campaigns', 'customers', 'orders', 'products'];

type Inventory = Record<string, { documents: number; indexes: number }>;
type Manifest = {
  version: 1;
  source: string;
  started: string;
  finished: string;
  before: Inventory;
  after: Inventory;
  sha256: string;
  bytes: number;
  contentSha256?: string;
  final?: { sourceFingerprint:string; contentSha256:string; checkedAt:string };
};

const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  /^(PATH|PATHEXT|TEMP|TMP|SYSTEMROOT|WINDIR|COMSPEC|USERPROFILE|LANG|LC_ALL)$/i.test(name)));

function waitForExit(child: ChildProcess, label: string) {
  return new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error(`${label} could not start`)));
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${label} exited with status ${code ?? 'interrupted'}`)));
  });
}

function listening(port: number) {
  return new Promise<boolean>(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const finish = (connected: boolean) => { socket.destroy(); resolve(connected); };
    socket.setTimeout(800, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

async function digest(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function inventory(db: mongo.Db): Promise<Inventory> {
  const collections = (await db.listCollections({}, { nameOnly: false }).toArray())
    .filter(row => row.type === 'collection').map(row => row.name).sort();
  if (!essentialCollections.every(name => collections.includes(name))) throw new Error('Expected PriyoPet collections are missing');
  const result: Inventory = {};
  for (const name of collections) {
    const collection = db.collection(name);
    const [documents, indexes] = await Promise.all([collection.countDocuments({}, { maxTimeMS: 25_000 }), collection.indexes()]);
    result[name] = { documents, indexes: indexes.length };
  }
  return result;
}

async function contentDigest(db:mongo.Db, entries:Inventory) {
  const hash=createHash('sha256');
  for(const name of Object.keys(entries).sort()) {
    hash.update(JSON.stringify([name,entries[name].documents,entries[name].indexes])+'\n');
    let scanned=0;
    for await(const value of db.collection(name).find({}, {maxTimeMS:60_000}).sort({_id:1})) {
      hash.update(mongo.BSON.EJSON.stringify(value,{relaxed:false})+'\n');
      scanned++;
    }
    if(scanned!==entries[name].documents)throw new Error('Source content changed while calculating its archive digest');
  }
  return hash.digest('hex');
}

async function sourceConnection() {
  const path = resolve('.env');
  const raw = parseEnv(await readFile(path, 'utf8')).MONGODB_URI;
  const url = URL.parse(raw ?? '');
  if (!raw || !url || url.protocol !== 'mongodb+srv:' || !url.hostname.endsWith('.mongodb.net') ||
      url.pathname !== '/' + sourceDatabase || !url.username || !url.password || url.hash || url.port ||
      [...url.searchParams].some(([key, value]) => /^(tls|ssl)$/i.test(key) && value.toLowerCase() !== 'true' ||
        /^(tlsInsecure|tlsAllowInvalidCertificates|tlsAllowInvalidHostnames|directConnection)$/i.test(key) && value.toLowerCase() !== 'false')) {
    throw new Error('Verify the existing Atlas SRV and explicit PriyoPet database in server/.env');
  }
  const client = new mongo.MongoClient(raw, { retryWrites: false, readPreference: 'primary', serverSelectionTimeoutMS: 10_000,
    appName: 'PriyoPetAtlasReadOnlyRehearsal' });
  return { client, uri: raw };
}

async function executable(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required`);
  return realpath(value);
}

async function backup(root: string, final = false) {
  if(final&&process.env.PRIYOPET_ATLAS_FINAL_BACKUP_APPROVED!==sourceDatabase)
    throw new Error('Explicit final backup approval is required');
  const [dumpTool, age] = await Promise.all([executable('PRIYOPET_MONGODUMP'), executable('PRIYOPET_AGE')]);
  const recipient = process.env.PRIYOPET_ATLAS_BACKUP_RECIPIENT?.trim() ?? '';
  if (!/^age1[a-z0-9]{58,4096}$/.test(recipient)) throw new Error('A valid archive recipient is required');
  const { client: source, uri } = await sourceConnection();
  try {
    const frozen=final?await requireAtlasFence(uri):undefined;
    await source.connect();
    const db = source.db(sourceDatabase);
    const started = new Date().toISOString();
    const before = await inventory(db);
    const contentSha256=await contentDigest(db,before);
    const folder = await mkdtemp(join(root, 'atlas-'));
    const output = join(folder, 'source.archive.gz.age');
    const cliConfig = join(folder, 'source-config.local');
    await writeFile(cliConfig, `uri: ${JSON.stringify(uri)}\n`, { flag: 'wx', mode: 0o600 });
    try {
      const encrypt = spawn(age, ['--encrypt', '--recipient', recipient, '--output', output],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: cleanEnv });
      const dump = spawn(dumpTool, ['--config', cliConfig, '--db', sourceDatabase, '--archive', '--gzip', '--readPreference', 'primary'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: cleanEnv });
      try {
        await Promise.all([waitForExit(dump, 'Atlas archive'), waitForExit(encrypt, 'Archive encryption'), pipeline(dump.stdout, encrypt.stdin)]);
      } catch (error) {
        if (dump.exitCode === null) dump.kill();
        if (encrypt.exitCode === null) encrypt.kill();
        throw error;
      }
    } finally { await unlink(cliConfig); }
    const after = await inventory(db);
    if(contentSha256!==await contentDigest(db,after))throw new Error('Source content changed while taking the encrypted archive. Retry the read-only snapshot.');
    let proof:Manifest['final'];
    if(frozen){
      const rechecked=await requireAtlasFence(uri);
      if(rechecked.fingerprint!==frozen.fingerprint)throw new Error('Frozen Atlas source identity changed');
      proof={ sourceFingerprint:frozen.fingerprint,contentSha256,checkedAt:rechecked.checkedAt };
    }
    const manifest: Manifest = { version: 1, source: sourceDatabase, started, finished: new Date().toISOString(), before, after,
      sha256: await digest(output), bytes: (await stat(output)).size,contentSha256, ...(proof?{final:proof}:{}) };
    await writeFile(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
    console.info(JSON.stringify({ snapshot: basename(folder), bytes: manifest.bytes, checksum: manifest.sha256,
      collections: Object.keys(before).length, inventoryUnchanged: JSON.stringify(before) === JSON.stringify(after), final:Boolean(proof) }));
  } finally { await source.close(); }
}

async function restore(root: string, name: string, action: string, apply: boolean) {
  if (!/^atlas-[A-Za-z0-9]{6}$/.test(name)) throw new Error('Select a recorded archive name');
  const folder = await realpath(join(root, name));
  if (dirname(folder) !== root) throw new Error('Archive must be inside the protected work area');
  const archive = join(folder, 'source.archive.gz.age');
  const manifest: Manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'));
  if (manifest.version !== 1 || manifest.source !== sourceDatabase || manifest.sha256 !== await digest(archive) ||
      manifest.bytes !== (await stat(archive)).size) throw new Error('Archive identity or checksum mismatch');
  if(action==='restore-and-migrate'&&(!manifest.final||JSON.stringify(manifest.before)!==JSON.stringify(manifest.after)||
    (apply&&process.env.PRIYOPET_ATLAS_CUTOVER_APPROVED_SHA256!==manifest.sha256)))
    throw new Error('Hosted migration requires a final frozen archive and digest-specific approval for writes');
  const [restoreTool, age, mongod, identity] = await Promise.all([
    executable('PRIYOPET_MONGORESTORE'), executable('PRIYOPET_AGE'), executable('PRIYOPET_REHEARSAL_MONGOD'), executable('PRIYOPET_ATLAS_BACKUP_IDENTITY'),
  ]);
  const port = Number(process.env.PRIYOPET_ATLAS_RESTORE_PORT ?? 55679);
  if (!Number.isInteger(port) || port < 55670 || port > 55689) throw new Error('Select an isolated MongoDB rehearsal port');
  const target = await mkdtemp(join(root, 'restored-'));
  const storage = join(target, 'data');
  await mkdir(storage);
  const address = `mongodb://127.0.0.1:${port}/`;
  if (await listening(port)) throw new Error('The rehearsal port is already in use');
  const daemon = spawn(mongod, ['--bind_ip', '127.0.0.1', '--port', String(port), '--dbpath', storage,
    '--logpath', join(target, 'mongo.log'), '--setParameter', 'ttlMonitorEnabled=false'],
    { windowsHide: true, stdio: 'ignore', env: cleanEnv });
  const exited = new Promise<void>(resolve => { daemon.once('error', () => resolve()); daemon.once('close', () => resolve()); });
  const client = new mongo.MongoClient(address, { directConnection: true, serverSelectionTimeoutMS: 10_000 });
  let verified = false;
  try {
    const startupDeadline = Date.now() + 90_000;
    while (daemon.exitCode === null && Date.now() < startupDeadline && !await listening(port)) await delay(250);
    if (daemon.exitCode !== null || Date.now() >= startupDeadline) throw new Error('Isolated MongoDB daemon did not open its loopback port');
    const options = await client.db('admin').command({ getCmdLineOpts: 1 })
      .catch(() => { throw new Error('Could not authenticate the isolated MongoDB daemon identity'); });
    if (resolve(options.parsed?.storage?.dbPath ?? '') !== storage || options.parsed?.net?.bindIp !== '127.0.0.1')
      throw new Error('Loopback MongoDB daemon does not own the new rehearsal directory');
    verified = true;
    const decrypt = spawn(age, ['--decrypt', '--identity', identity, archive],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: cleanEnv });
    const load = spawn(restoreTool, ['--uri', address, '--archive', '--gzip', '--stopOnError',
      '--nsInclude', `${sourceDatabase}.*`, '--nsFrom', `${sourceDatabase}.*`, '--nsTo', `${restoreDatabase}.*`],
      { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: cleanEnv });
    try {
      await Promise.all([waitForExit(decrypt, 'Archive integrity verification'), waitForExit(load, 'Isolated archive restore'), pipeline(decrypt.stdout, load.stdin)]);
    } catch (error) {
      if (decrypt.exitCode === null) decrypt.kill();
      if (load.exitCode === null) load.kill();
      throw error;
    }
    const restored = await inventory(client.db(restoreDatabase));
    const differences = Object.keys({ ...manifest.after, ...restored }).filter(collection =>
      JSON.stringify(restored[collection]) !== JSON.stringify(manifest.after[collection]));
    const sameContent=manifest.contentSha256?manifest.contentSha256===await contentDigest(client.db(restoreDatabase),restored):undefined;
    if(sameContent===false)throw new Error('Restored content differs from the Atlas snapshot');
    await writeFile(join(target, 'restore-verified.json'), JSON.stringify({ snapshot: name, restored, differences,sameContent }, null, 2), { flag: 'wx', mode: 0o600 });
    console.info(JSON.stringify({ restored: basename(target), collections: Object.keys(restored).length,
      documents: Object.values(restored).reduce((count, item) => count + item.documents, 0), collectionDifferences: differences.length,sameContent }));
    if (differences.length) process.exitCode = 2;
    else if (action==='inspect-exceptions') {
      const {data}=await readAtlasData(client.db(restoreDatabase),restored);
      const issues=inspectAtlasExceptions(data);
      await writeFile(join(target,'exception-inventory.json'),JSON.stringify(issues,null,2),{flag:'wx',mode:0o600});
      console.info(JSON.stringify(issues.counts));
    } else if(action==='inspect-b2-images'||action==='copy-b2-images'){
      if(sameContent!==true)throw new Error('Restored content differs from the verified archive');
      const {data}=await readAtlasData(client.db(restoreDatabase),restored);
      console.info(JSON.stringify(await copyAtlasB2Images(data,manifest.sha256,target,action==='copy-b2-images')));
    } else if (action==='restore-and-migrate') {
      const proof=manifest.final!;
      if(proof.contentSha256!==await contentDigest(client.db(restoreDatabase),restored))throw new Error('Restored content differs from the frozen Atlas source');
      const {data,present}=await readAtlasData(client.db(restoreDatabase),restored);
      const pgTarget=await openNeonProductionMigration();
      try{
        const result=await runAtlasMigration(pgTarget.pool,pgTarget.connection,{ archiveSha256:manifest.sha256,
          sourceFingerprint:proof.sourceFingerprint,contentSha256:proof.contentSha256,resultDirectory:target,data,present,
          verifySource:async()=>{
            const {client:atlas,uri}=await sourceConnection();
            try{
              const fence=await requireAtlasFence(uri);
              if(fence.fingerprint!==proof.sourceFingerprint)throw new Error('Frozen Atlas cluster identity changed');
              await atlas.connect();
              const db=atlas.db(sourceDatabase);
              if(await contentDigest(db,await inventory(db))!==proof.contentSha256)throw new Error('Frozen Atlas content has changed since the final backup');
            } finally{await atlas.close();}
          } },{apply,requireTls:true});
        console.info(JSON.stringify(result));
        if(!result.dryRun&&result.outcome!=='ready')process.exitCode=2;
      }finally{await pgTarget.pool.end();}
    } else if (action==='restore-and-convert') {
      if (process.env.PRIYOPET_ATLAS_REHEARSAL_APPROVED !== manifest.sha256)
        throw new Error('Rehearsal digest does not match the verified archive');
      const conversion = spawn(process.execPath, ['--import', 'tsx', 'scripts/atlas-migrate-rehearsal.ts', basename(target), String(port)],
        { windowsHide: true, stdio: 'inherit', env: { ...cleanEnv, POSTGRES_TEST_DATABASE_URL: process.env.POSTGRES_TEST_DATABASE_URL,
          POSTGRES_CONNECT_TIMEOUT_MS: process.env.POSTGRES_CONNECT_TIMEOUT_MS ?? '15000',
          PRIYOPET_ATLAS_B2_REVIEW:process.env.PRIYOPET_ATLAS_B2_REVIEW,
          PRIYOPET_ATLAS_B2_MAP_SHA256:process.env.PRIYOPET_ATLAS_B2_MAP_SHA256,
          PRIYOPET_ATLAS_REHEARSAL_APPROVED: manifest.sha256 } });
      process.exitCode = await new Promise<number>((resolve, reject) => {
        conversion.once('error', reject);
        conversion.once('close', code => resolve(code ?? 1));
      });
    }
  } finally {
    // End only the child created for this restore. An existing loopback server is never stopped.
    if (verified && daemon.exitCode === null) {
      await client.db('admin').command({ shutdown: 1, force: false }, { timeoutMS: 5000 }).catch(() => undefined);
    }
    await client.close();
    if (daemon.exitCode === null) daemon.kill();
    await exited;
  }
}

async function main() {
  const [action = 'inventory', name, mode, extra] = process.argv.slice(2);
  if (!['inventory', 'backup', 'final-backup', 'restore', 'restore-and-convert','inspect-exceptions','inspect-b2-images','copy-b2-images','restore-and-migrate','production-preflight','verify-fence','record-dispositions'].includes(action)||
    (mode!==undefined&&(action!=='restore-and-migrate'||mode!=='--apply'))||extra!==undefined)
    throw new Error('Select a supported Atlas migration action');
  if(action==='production-preflight'){
    console.info(JSON.stringify(await inspectNeonProductionMigration()));
    return;
  }
  if(action==='record-dispositions'){
    console.info(JSON.stringify(await recordAtlasDispositions(name??'')));
    return;
  }
  if (process.env.PRIYOPET_ATLAS_READ_APPROVED !== sourceDatabase) throw new Error('Explicit source rehearsal approval is required');
  if(action==='verify-fence'){
    const {uri}=await sourceConnection();
    const fence=await inspectAtlasFence(uri);
    console.info(JSON.stringify({principals:fence.principals,writable:fence.writable,verified:fence.writable===0}));
    if(fence.writable)process.exitCode=2;
    return;
  }
  if (action === 'inventory') {
    const { client } = await sourceConnection();
    try {
      await client.connect();
      const result = await inventory(client.db(sourceDatabase));
      console.info(JSON.stringify({ source: sourceDatabase, collections: Object.keys(result).length,
        documents: Object.values(result).reduce((count, item) => count + item.documents, 0) }));
    } finally { await client.close(); }
    return;
  }
  const protectedPrefix = await realpath(resolve('postgres.local'));
  const root = await realpath(join(protectedPrefix, 'atlas-round93'));
  if (dirname(root) !== protectedPrefix) throw new Error('Use the protected, Git-ignored Atlas backup area');
  if (action === 'backup'||action==='final-backup') await backup(root,action==='final-backup');
  else await restore(root, name ?? '', action, mode==='--apply');
}

void main().catch((error: unknown) => {
  const details = error instanceof Error ? error.message : '';
  const safe = /^(?:[A-Za-z ]+(?:exited with status [a-z0-9 -]+|could not start)|Verify the existing Atlas|Expected PriyoPet collections|Atlas configuration changed|Archive identity|Select (?:an isolated|a recorded|a supported)|Loopback MongoDB daemon|Could not verify|Explicit (?:source|final backup)|Use the protected|A valid archive recipient|PRIYOPET_[A-Z_]+ is required|Hosted migration requires|Frozen Atlas|Frozen source|Source content changed|Restored content differs|Manual Atlas review|Atlas still has write-capable|Neon (?:cutover|direct endpoint)|Production migration database|Production runtime login)/.test(details);
  console.error(safe ? details : 'Atlas rehearsal stopped. Check access, protective storage and backup tool configuration.');
  process.exitCode = 1;
});

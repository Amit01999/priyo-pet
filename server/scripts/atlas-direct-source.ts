import { createHash } from 'node:crypto';
import { mongo } from 'mongoose';
import { z } from 'zod';
import { convertAtlasValue, sourceNames, type AtlasData } from './atlas-conversion.js';

const sha=z.string().regex(/^[a-f0-9]{64}$/);
const counts=z.object({documents:z.number().int().nonnegative(),indexes:z.number().int().nonnegative()}).strict();
const sourceManifest=z.object({
  version:z.literal(1),source:z.literal('priyopet'),sourceFingerprint:sha,contentSha256:sha,
  inventory:z.record(z.string(),counts),rawBytes:z.number().int().nonnegative(),
}).strict();
export const directManifestSchema=sourceManifest.extend({approvedDigest:sha});
export type DirectManifest=z.infer<typeof directManifestSchema>;
const snapshotIdentity=sourceManifest.extend({version:z.literal(2),mode:z.literal('point-in-time')});
const snapshotManifest=snapshotIdentity.extend({approvedDigest:sha});
export type SnapshotManifest=z.infer<typeof snapshotManifest>;
export const requiredAtlasCollections=['admins','appointments','campaigns','customers','orders','products'];
// Bound the in-memory import. The converter currently materializes every supported record.
export const maxAtlasBsonBytes=64*1024*1024;
const maxDocuments=100_000;
const modes=new Set<string>(sourceNames);

function update(hash:ReturnType<typeof createHash>,data:Buffer|string) {
  // Delimit raw BSON, which can itself contain any byte value.
  const bytes=Buffer.isBuffer(data)?data:Buffer.from(data,'utf8');
  const prefix=Buffer.allocUnsafe(4);
  prefix.writeUInt32LE(bytes.length);
  hash.update(prefix).update(bytes);
}

async function catalogue(db:mongo.Db,exportAll=false) {
  const collections=(await db.listCollections({}, {nameOnly:false}).toArray())
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const present=new Set(collections.map(row=>row.name));
  if(!exportAll&&!requiredAtlasCollections.every(name=>present.has(name)))throw new Error('Expected PriyoPet collections are missing');
  // Refuse unsupported source structures before a target connection. They stay intact in Atlas.
  if(!exportAll&&collections.some(row=>row.type!=='collection'||!modes.has(row.name)))
    throw new Error('Unclassified Atlas collection or view requires a mapping review');
  return {collections,present};
}

async function collectionIndexes(db:mongo.Db,name:string) {
  return (await db.collection(name).indexes()).map(index=>({...index,name:z.string().min(1).parse(index.name)}))
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
}

// listCollections and listIndexes do not support snapshot read concern. Verify the catalogue
// on either side of each snapshot, including collection UUIDs to detect replacements.
async function snapshotCatalogue(db:mongo.Db,exportAll:boolean) {
  const {collections,present}=await catalogue(db,exportAll);
  const entries=[];
  for(const collection of collections){
    const {name,type,options,info}=collection;
    const indexes=type==='view'?[]:await collectionIndexes(db,name);
    entries.push({name,options,uuid:info?.uuid,indexes,...(exportAll?{type}:{})});
  }
  return {entries,present};
}

function catalogueBytes(entries:Awaited<ReturnType<typeof snapshotCatalogue>>['entries']) {
  return mongo.BSON.EJSON.stringify(entries,{relaxed:false});
}

async function scan(db:mongo.Db,capture:boolean,session?:mongo.ClientSession,exportAll=false,exportDocuments?:Buffer[]) {
  const snapshot=session?await snapshotCatalogue(db,exportAll):undefined;
  const {collections,present}=snapshot?{collections:snapshot.entries,present:snapshot.present}:await catalogue(db);
  const data=Object.fromEntries(sourceNames.map(name=>[name,[]])) as unknown as AtlasData;
  const hash=createHash('sha256');
  hash.update(exportAll?'PriyoPet snapshot export BSON v1\0':snapshot?'PriyoPet point-in-time BSON v1\0':'PriyoPet frozen direct BSON v1\0');
  if(snapshot)update(hash,catalogueBytes(snapshot.entries));
  const inventory:DirectManifest['inventory']=Object.create(null);
  let rawBytes=0,documents=0;
  for(const [position,collection] of collections.entries()) {
    const name=collection.name;
    const source=db.collection(name);
    const indexes=snapshot?snapshot.entries[position].indexes:await collectionIndexes(db,name);
    if(!snapshot)update(hash,mongo.BSON.EJSON.stringify({name,options:collection.options,indexes},{relaxed:false}));
    let scanned=0;
    if(exportAll&&snapshot?.entries[position].type==='view'){
      inventory[name]={documents:0,indexes:0};
      continue;
    }
    const cursor=source.find({}, {maxTimeMS:60_000,raw:true,batchSize:128,
      ...(session?{session,collation:{locale:'simple'},...(indexes.some(index=>index.name==='_id_')?{hint:'_id_'}:{})}:{})}).sort({_id:1});
    try {
      for await(const raw of cursor) {
        if(!Buffer.isBuffer(raw)) throw new Error('The exact BSON source read is unavailable');
        rawBytes+=raw.length;
        documents++;
        if(rawBytes>maxAtlasBsonBytes||documents>maxDocuments)throw new Error('Direct source exceeds the reviewed memory bounds');
        update(hash,raw);
        exportDocuments?.push(raw);
        if(capture)data[name as keyof AtlasData].push(convertAtlasValue(mongo.BSON.deserialize(raw)) as Record<string,unknown>);
        scanned++;
      }
    } finally { await cursor.close(); }
    inventory[name]={documents:scanned,indexes:indexes.length};
    update(hash,JSON.stringify([name,scanned]));
  }
  if(snapshot&&catalogueBytes(snapshot.entries)!==catalogueBytes((await snapshotCatalogue(db,exportAll)).entries))
    throw new Error('Atlas snapshot collection or index metadata changed during extraction');
  return {data,present,inventory,rawBytes,contentSha256:hash.digest('hex'),views:snapshot?.entries.filter(row=>row.type==='view').map(row=>row.name)??[]};
}

function digestFor(manifest:z.infer<typeof sourceManifest>|z.infer<typeof snapshotIdentity>) {
  const sorted=Object.fromEntries(Object.keys(manifest.inventory).sort().map(name=>[name,manifest.inventory[name]]));
  const domain=manifest.version===1?'priyopet-frozen-direct-v1':'priyopet-point-in-time-v1';
  return createHash('sha256').update(JSON.stringify([domain,manifest.sourceFingerprint,
    manifest.contentSha256,manifest.rawBytes,sorted])).digest('hex');
}

export function parseDirectManifest(input:unknown) {
  const parsed=directManifestSchema.parse(input);
  if(digestFor(parsed)!==parsed.approvedDigest)throw new Error('Frozen-source digest evidence did not match');
  return parsed;
}

export function directApproval(manifest:DirectManifest,supplied:string|undefined) {
  if(supplied!==manifest.approvedDigest) throw new Error('Explicit approval must match the exact frozen-source digest');
}

type Fence=()=>Promise<{fingerprint:string}>;

/** Independent scans attest the exact source bytes used by the in-memory converter. */
export async function captureDirectSource(db:mongo.Db,verifyFence:Fence) {
  const before=await verifyFence();
  const loaded=await scan(db,true);
  const repeated=await scan(db,false);
  const after=await verifyFence();
  if(before.fingerprint!==after.fingerprint||loaded.contentSha256!==repeated.contentSha256)
    throw new Error('Frozen Atlas content or scope changed during direct capture');
  const identity=sourceManifest.parse({version:1,source:'priyopet',sourceFingerprint:before.fingerprint,
    contentSha256:loaded.contentSha256,inventory:loaded.inventory,rawBytes:loaded.rawBytes});
  return {data:loaded.data,present:loaded.present,manifest:{...identity,approvedDigest:digestFor(identity)}};
}

export async function verifyDirectSource(db:mongo.Db,verifyFence:Fence,manifest:DirectManifest) {
  if((await verifyFence()).fingerprint!==manifest.sourceFingerprint)throw new Error('Frozen Atlas identity changed');
  const check=await scan(db,false);
  if(check.contentSha256!==manifest.contentSha256||(await verifyFence()).fingerprint!==manifest.sourceFingerprint)
    throw new Error('Frozen Atlas content changed after review');
}

export function parseSnapshotManifest(input:unknown) {
  const parsed=snapshotManifest.parse(input);
  if(digestFor(parsed)!==parsed.approvedDigest)throw new Error('Atlas snapshot digest evidence did not match');
  return parsed;
}

async function scanSnapshot(client:mongo.MongoClient,capture:boolean,exportAll=false,exportDocuments?:Buffer[]) {
  const session=client.startSession({snapshot:true,causalConsistency:false});
  try {
    return await scan(client.db('priyopet'),capture,session,exportAll,exportDocuments);
  } finally { await session.endSession(); }
}

export async function scanAtlasForExport(client:mongo.MongoClient,materialize:boolean) {
  const documents=materialize?[] as Buffer[]:undefined;
  const {inventory,rawBytes,contentSha256,views}=await scanSnapshot(client,false,true,documents);
  return {inventory,rawBytes,contentSha256,views,bson:documents&&Buffer.concat(documents,rawBytes)};
}

export async function captureSnapshotSource(client:mongo.MongoClient,verifyReader:Fence) {
  const {fingerprint}=await verifyReader();
  const loaded=await scanSnapshot(client,true);
  const identity=snapshotIdentity.parse({version:2,mode:'point-in-time',source:'priyopet',sourceFingerprint:fingerprint,
    contentSha256:loaded.contentSha256,inventory:loaded.inventory,rawBytes:loaded.rawBytes});
  const manifest={...identity,approvedDigest:digestFor(identity)};
  await verifySnapshotSource(client,verifyReader,manifest);
  return {data:loaded.data,present:loaded.present,manifest};
}

export async function verifySnapshotSource(client:mongo.MongoClient,verifyReader:Fence,manifest:SnapshotManifest) {
  if((await verifyReader()).fingerprint!==manifest.sourceFingerprint)throw new Error('Atlas snapshot source identity changed');
  const check=await scanSnapshot(client,false);
  if(check.contentSha256!==manifest.contentSha256||(await verifyReader()).fingerprint!==manifest.sourceFingerprint)
    throw new Error('Atlas snapshot content or source identity changed after review');
}

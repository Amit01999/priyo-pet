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
const essential=['admins','appointments','campaigns','customers','orders','products'];
// Bound the in-memory import. The converter currently materializes every supported record.
const maxRawBytes=64*1024*1024;
const maxDocuments=100_000;
const modes=new Set<string>(sourceNames);

function update(hash:ReturnType<typeof createHash>,data:Buffer|string) {
  // Delimit raw BSON, which can itself contain any byte value.
  const bytes=Buffer.isBuffer(data)?data:Buffer.from(data,'utf8');
  const prefix=Buffer.allocUnsafe(4);
  prefix.writeUInt32LE(bytes.length);
  hash.update(prefix).update(bytes);
}

async function scan(db:mongo.Db,capture:boolean) {
  const collections=(await db.listCollections({}, {nameOnly:false}).toArray())
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const present=new Set(collections.map(row=>row.name));
  if(!essential.every(name=>present.has(name)))throw new Error('Expected PriyoPet collections are missing');
  // Refuse unsupported source structures before a target connection. They stay intact in Atlas.
  if(collections.some(row=>row.type!=='collection'||!modes.has(row.name)))
    throw new Error('Unclassified Atlas collection or view requires a mapping review');
  const data=Object.fromEntries(sourceNames.map(name=>[name,[]])) as unknown as AtlasData;
  const hash=createHash('sha256');
  hash.update('PriyoPet frozen direct BSON v1\0');
  const inventory:DirectManifest['inventory']={};
  let rawBytes=0,documents=0;
  for(const collection of collections) {
    const name=collection.name;
    const source=db.collection(name);
    const indexes=(await source.indexes()).map(index=>({...index,name:z.string().min(1).parse(index.name)}))
      .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    update(hash,mongo.BSON.EJSON.stringify({name,options:collection.options,indexes},{relaxed:false}));
    let scanned=0;
    const cursor=source.find({}, {maxTimeMS:60_000,raw:true,batchSize:128}).sort({_id:1});
    try {
      for await(const raw of cursor) {
        if(!Buffer.isBuffer(raw)) throw new Error('The exact BSON source read is unavailable');
        rawBytes+=raw.length;
        documents++;
        if(rawBytes>maxRawBytes||documents>maxDocuments)throw new Error('Direct source exceeds the reviewed memory bounds');
        update(hash,raw);
        if(capture)data[name as keyof AtlasData].push(convertAtlasValue(mongo.BSON.deserialize(raw)) as Record<string,unknown>);
        scanned++;
      }
    } finally { await cursor.close(); }
    inventory[name]={documents:scanned,indexes:indexes.length};
    update(hash,JSON.stringify([name,scanned]));
  }
  return {data,present,inventory,rawBytes,contentSha256:hash.digest('hex')};
}

function digestFor(manifest:z.infer<typeof sourceManifest>) {
  const sorted=Object.fromEntries(Object.keys(manifest.inventory).sort().map(name=>[name,manifest.inventory[name]]));
  return createHash('sha256').update(JSON.stringify(['priyopet-frozen-direct-v1',manifest.sourceFingerprint,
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

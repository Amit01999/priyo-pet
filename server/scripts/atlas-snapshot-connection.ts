import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { mongo } from 'mongoose';
import { z } from 'zod';

export const atlasSourceHost='cluster0.hhqglzz.mongodb.net';
const database='priyopet';
const roleError='Atlas snapshot extraction requires a dedicated user with exactly read on priyopet';
const identitySchema=z.object({authInfo:z.object({
  authenticatedUsers:z.tuple([z.object({user:z.string().min(1),db:z.literal('admin')})]),
  authenticatedUserRoles:z.tuple([z.object({role:z.literal('read'),db:z.literal(database)})]),
})});
const helloSchema=z.object({isWritablePrimary:z.boolean().optional(),setName:z.string().min(1).optional(),
  msg:z.string().optional(),maxWireVersion:z.number().int().min(13),logicalSessionTimeoutMinutes:z.number().positive()});

export function snapshotSourceUrl(raw:string|undefined) {
  const url=URL.parse(raw??'');
  if(!url||url.protocol!=='mongodb+srv:'||url.hostname!==atlasSourceHost||url.pathname!==`/${database}`||
      !url.username||!url.password||url.hash||url.port)
    throw new Error('Atlas snapshot credential must use the approved SRV host and the explicit priyopet database');
  // Accept the standard Atlas Connect parameters. The driver settings below fix the
  // topology/read options, regardless of parameters used by the legacy application.
  for(const [key,value] of url.searchParams){
    if(!['appName','retryWrites','w','authSource'].includes(key)||(key==='authSource'&&value!=='admin'))
      throw new Error('Atlas snapshot credential contains unsupported connection options');
  }
  url.search='?authSource=admin';
  return url;
}

export async function verifySnapshotReader(client:mongo.MongoClient,origin:URL) {
  const db=client.db(database);
  const status=identitySchema.safeParse(await db.command({connectionStatus:1}));
  if(!status.success||status.data.authInfo.authenticatedUsers[0].user!==decodeURIComponent(origin.username))
    throw new Error(roleError);
  const hello=helloSchema.safeParse(await db.command({hello:1}));
  const topology=hello.success&&(hello.data.msg==='isdbgrid'?'mongos':hello.data.isWritablePrimary&&hello.data.setName);
  if(!topology)throw new Error('Atlas snapshot reads require MongoDB 5.0 or later with a reachable replica set primary or mongos');
  return {fingerprint:createHash('sha256').update(JSON.stringify(['priyopet-snapshot-reader-v1',origin.hostname,
    database,topology,status.data.authInfo.authenticatedUsers[0]])).digest('hex')};
}

export async function openSnapshotSource(root:string) {
  const file=join(root,'snapshot.env');
  const entry=await lstat(file).catch(error=>{
    if(error?.code==='ENOENT')throw new Error('Atlas snapshot credential is missing from postgres.local/atlas-round93/snapshot.env');
    throw error;
  });
  if(!entry.isFile()||entry.isSymbolicLink()||entry.size>16_384||await realpath(file)!==file)
    throw new Error('Atlas snapshot credential must be a regular file inside the protected rehearsal folder');
  const origin=snapshotSourceUrl(parseEnv(await readFile(file,'utf8')).PRIYOPET_ATLAS_SNAPSHOT_URI);
  const client=new mongo.MongoClient(origin.toString(),{tls:true,retryWrites:false,readPreference:'primary',
    serverSelectionTimeoutMS:10_000,appName:'PriyoPetAtlasSnapshotCopy'});
  return {client,verifyReader:()=>verifySnapshotReader(client,origin)};
}

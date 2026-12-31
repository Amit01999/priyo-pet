import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { mongo } from 'mongoose';
import { z } from 'zod';
import { convertAtlasValue, sourceNames, type AtlasData } from './atlas-conversion.js';
import { maxAtlasBsonBytes, requiredAtlasCollections, scanAtlasForExport } from './atlas-direct-source.js';
import { snapshotSourceUrl } from './atlas-snapshot-connection.js';
import { readAtlasSourceUri } from './atlas-source-connection.js';

const exec=promisify(execFile);
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const identity=z.object({mode:z.literal('bson-export'),database:z.literal('priyopet'),sourceFingerprint:sha,contentSha256:sha,fileSha256:sha,
  rawBytes:z.number().int().nonnegative().max(maxAtlasBsonBytes),views:z.array(z.string()),
  inventory:z.record(z.string(),z.object({documents:z.number().int().nonnegative().max(100_000),indexes:z.number().int().nonnegative()}).strict()),
}).strict();
const manifestSchema=identity.extend({approvedDigest:sha});
export type ExportManifest=z.infer<typeof manifestSchema>;
export const exportReviewName=/^export-[A-Za-z0-9]{6}$/;
const digest=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const approvalDigest=(value:z.infer<typeof identity>)=>digest(JSON.stringify(['priyopet-bson-export-v1',value.sourceFingerprint,
  value.contentSha256,value.fileSha256,value.rawBytes,[...value.views].sort(),
  Object.entries(value.inventory).sort(([left],[right])=>left<right?-1:left>right?1:0)]));

export function parseExportManifest(input:unknown) {
  const value=manifestSchema.parse(input);
  if(value.approvedDigest!==approvalDigest(value))throw new Error('Atlas export manifest digest did not match');
  return value;
}

export async function createExportManifest(client:mongo.MongoClient,sourceFingerprint:string) {
  const {inventory,rawBytes,contentSha256,views,bson}=await scanAtlasForExport(client,true);
  if(!bson)throw new Error('Atlas export did not produce BSON');
  const value=identity.parse({mode:'bson-export',database:'priyopet',sourceFingerprint,contentSha256,
    fileSha256:digest(bson),rawBytes,views,inventory});
  return {bson,manifest:{...value,approvedDigest:approvalDigest(value)}};
}

export async function openAtlasExportSource() {
  const origin=snapshotSourceUrl(await readAtlasSourceUri());
  const client=new mongo.MongoClient(origin.toString(),{tls:true,retryWrites:false,readPreference:'primary',
    serverSelectionTimeoutMS:10_000,appName:'PriyoPetAtlasReadOnlyExport'});
  const inspect=async()=>{
    const db=client.db('priyopet');
    const status=await db.command({connectionStatus:1});
    const users=z.tuple([z.object({user:z.string(),db:z.string()})]).safeParse(status.authInfo?.authenticatedUsers);
    const hello=await db.command({hello:1});
    const topology=hello.msg==='isdbgrid'?'mongos':hello.isWritablePrimary===true&&typeof hello.setName==='string'&&hello.setName;
    if(!users.success||users.data[0].user!==decodeURIComponent(origin.username)||!topology||hello.maxWireVersion<13||
       !Number.isInteger(hello.logicalSessionTimeoutMinutes))throw new Error('Atlas export requires the configured Atlas identity and point-in-time read support');
    return digest(JSON.stringify(['priyopet-atlas-export-source-v1',origin.hostname,'priyopet',topology,users.data[0]]));
  };
  return {
    capture:async()=>createExportManifest(client,await inspect()),
    verify:async(manifest:ExportManifest)=>{
      if(await inspect()!==manifest.sourceFingerprint)throw new Error('Atlas export source identity changed');
      const check=await scanAtlasForExport(client,false);
      if(check.contentSha256!==manifest.contentSha256||await inspect()!==manifest.sourceFingerprint)
        throw new Error('Atlas export source content changed since capture');
    },
    close:()=>client.close(),
  };
}

// The directory is empty until its owner-only permissions have been set and verified.
export async function privateExportDirectory(root:string,prefix='export-') {
  const folder=await realpath(await mkdtemp(join(root,prefix)));
  if(dirname(folder)!==root)throw new Error('Atlas export directory is outside the protected root');
  if(process.platform==='win32'){
    const script=`$ErrorActionPreference = 'Stop'
      $folder = $env:PRIYOPET_EXPORT_ACL_FOLDER
      $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
      $acl = [Security.AccessControl.DirectorySecurity]::new()
      $acl.SetOwner($owner)
      $acl.SetAccessRuleProtection($true, $false)
      $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
      Set-Acl -LiteralPath $folder -AclObject $acl
      $verified = Get-Acl -LiteralPath $folder
      $rules = @($verified.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
      if (!$verified.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $owner.Value) { exit 1 }`;
    await exec('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
      {env:{...process.env,PRIYOPET_EXPORT_ACL_FOLDER:folder},windowsHide:true,timeout:10_000});
  }else if((await stat(folder)).mode&0o077){
    throw new Error('Atlas export directory has permissions for other users');
  }
  return folder;
}

export async function writeExportEvidence(folder:string,name:string,value:unknown) {
  await writeFile(join(folder,name),JSON.stringify(value,null,2),{flag:'wx',mode:0o600});
}

export async function readExportEvidence(folder:string,name:string,maxBytes=2_000_000) {
  const file=join(folder,name);
  const stats=await lstat(file);
  if(!stats.isFile()||stats.size>maxBytes||await realpath(file)!==file)throw new Error('Atlas export file is invalid or outside the protected directory');
  return readFile(file);
}

export async function loadExportData(folder:string,manifest:ExportManifest) {
  const present=new Set(Object.keys(manifest.inventory));
  const recognized=new Set<string>(sourceNames);
  if(manifest.views.length||[...present].some(name=>!recognized.has(name))||
     !requiredAtlasCollections.every(name=>present.has(name)))throw new Error('Atlas export inventory includes a collection without a reviewed PostgreSQL mapping');
  const bytes=await readExportEvidence(folder,'source.bson',maxAtlasBsonBytes);
  if(bytes.length!==manifest.rawBytes||digest(bytes)!==manifest.fileSha256)throw new Error('Atlas export BSON length or checksum changed');
  const data=Object.fromEntries(sourceNames.map(name=>[name,[]])) as unknown as AtlasData;
  const rawRecords=new Map<string,Buffer>();
  let offset=0;
  for(const name of [...present].sort() as (keyof AtlasData)[]){
    for(let count=0;count<manifest.inventory[name].documents;count++){
      if(offset+4>bytes.length)throw new Error('Atlas export BSON record length is invalid');
      const length=bytes.readInt32LE(offset);
      if(length<5||offset+length>bytes.length||bytes[offset+length-1]!==0)throw new Error('Atlas export BSON record length is invalid');
      const raw=bytes.subarray(offset,offset+length);
      const document=convertAtlasValue(mongo.BSON.deserialize(raw)) as Record<string,unknown>;
      data[name].push(document);
      if(name==='carts'||name==='orders'||name==='products')rawRecords.set(JSON.stringify([name,document._id]),raw);
      offset+=length;
    }
  }
  if(offset!==bytes.length)throw new Error('Atlas export BSON document counts do not match the manifest');
  return {data,present,rawRecords};
}

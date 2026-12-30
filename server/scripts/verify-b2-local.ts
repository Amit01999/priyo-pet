import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { DeleteObjectCommand, GetBucketAclCommand, HeadObjectCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { createB2Media, imageKey, mediaDigest, optimizePublicImage, originalImageKey, productionMediaConfiguration } from '../src/db/postgres/application/b2Media.js';
import { createB2PrivateObjects } from '../src/db/postgres/application/privateObjects.js';
import { createPrivateUploadStore } from '../src/db/postgres/application/privateUploadStore.js';
import { workspacePdf } from '../src/db/postgres/application/prescriptions.js';

const deadline=()=>({abortSignal:AbortSignal.timeout(12_000)});

async function main(){
  if(process.env.VERCEL||process.env.CI||process.env.PRIYOPET_B2_LOCAL_VERIFICATION!=='synthetic-only')
    throw new Error('Use the approved standalone local verification environment');
  const env=parseEnv(await readFile(new URL('../.env',import.meta.url),'utf8'));
  const config=productionMediaConfiguration(env);
  const prefix='verification/local-'+randomUUID()+'/';
  const scoped={...config,prefix};
  const media=createB2Media(scoped);
  const upload=createPrivateUploadStore(scoped);
  const mirror=createB2PrivateObjects(scoped,'local-b2-synthetic');
  const {client,bucket}=config;
  const planned=new Set<string>();
  const receipt={publicImages:0,privateFiles:0,anonymousDenied:false,tamperedPathDenied:false,expiredDenied:false};
  async function clean(){
    const response=await client.send(new ListObjectVersionsCommand({Bucket:bucket,Prefix:prefix,MaxKeys:20}),deadline());
    if(response.IsTruncated)throw new Error('Synthetic version set needs manual review');
    const versions=[...response.Versions??[],...response.DeleteMarkers??[]];
    if(versions.some(row=>!row.Key||!planned.has(row.Key)||!row.VersionId||row.VersionId==='null'))
      throw new Error('Unexpected object in the synthetic verification prefix');
    for(const row of versions)await client.send(new DeleteObjectCommand({Bucket:bucket,Key:row.Key,VersionId:row.VersionId}),deadline());
    const after=await client.send(new ListObjectVersionsCommand({Bucket:bucket,Prefix:prefix,MaxKeys:1}),deadline());
    assert(!after.IsTruncated&&!after.Versions?.length&&!after.DeleteMarkers?.length);
    return versions.length;
  }
  let cleanup=0;
  try{
    const acl=await client.send(new GetBucketAclCommand({Bucket:bucket}),deadline());
    assert(acl.Owner?.ID&&acl.Grants?.length&&acl.Grants.every(entry=>
      entry.Grantee?.Type==='CanonicalUser'&&entry.Grantee.ID===acl.Owner?.ID&&entry.Permission==='FULL_CONTROL'));
    // Establish version listing before the first upload. This command never lists other prefixes.
    await clean();
    const id=randomUUID();
    const png=await sharp({create:{width:900,height:600,channels:3,background:'#326254'}}).png().toBuffer();
    const renditions=await optimizePublicImage(png,'image/png');
    for(const [path,data,type] of [[originalImageKey(id),png,'image/png'],
      [imageKey(id,'480'),renditions['480'].data,'image/webp'],
      [imageKey(id,'1280'),renditions['1280'].data,'image/webp']] as const){
      planned.add(prefix+path);
      const saved=await media.put(path,data,type);
      assert(saved.version&&saved.version!=='null');
      assert((await media.read(path,{bytes:data.length,checksum:mediaDigest(data),version:saved.version})).data.equals(data));
      receipt.publicImages++;
    }
    assert.equal((await sharp(renditions['480'].data).metadata()).width,480);
    const pdf=await workspacePdf('Synthetic archive verification',['কৃত্রিম যাচাই / Synthetic file']);
    let expires:string|undefined;
    for(const {data,media_type} of [{data:png,media_type:'image/png'},{data:pdf,media_type:'application/pdf'}]){
      const id=randomUUID(),checksum=mediaDigest(data);
      const intent={id,media_type,bytes:data.length,checksum};
      const draft=prefix+'temporary-uploads/'+id,object=prefix+'attachments/'+id;
      planned.add(draft);planned.add(object);
      const grant=await upload.grant(intent);
      const sent=await fetch(grant.url,{method:'PUT',headers:grant.headers,body:new Uint8Array(data),redirect:'error',...deadlineToFetch()});
      await sent.body?.cancel();
      assert(sent.ok);
      const payload=await upload.read(intent);
      assert(payload.equals(data));
      await mirror.put({id,payload,bytes:data.length,media_type});
      const signed=await mirror.signedDownload!(id,media_type,media_type==='image/png'?'fixture.png':'fixture.pdf',intent);
      const link=new URL(signed);
      const head=await client.send(new HeadObjectCommand({Bucket:bucket,Key:object}),deadline());
      assert(head.VersionId&&link.searchParams.get('versionId')===head.VersionId&&link.searchParams.get('X-Amz-Expires')==='45');
      const confirmed=await fetch(link,{redirect:'error',...deadlineToFetch()});
      assert(confirmed.ok&&Buffer.from(await confirmed.arrayBuffer()).equals(data));
      link.search='';
      const anonymous=await fetch(link,{redirect:'error',...deadlineToFetch()});
      await anonymous.body?.cancel();
      assert([401,403].includes(anonymous.status));
      receipt.anonymousDenied=true;
      const other=new URL(signed);
      other.pathname=other.pathname.replace(id,randomUUID());
      const invalid=await fetch(other,{redirect:'error',...deadlineToFetch()});
      await invalid.body?.cancel();
      assert([401,403].includes(invalid.status));
      receipt.tamperedPathDenied=true;
      expires=signed;
      receipt.privateFiles++;
    }
    if(expires){
      await delay(48_000);
      const expired=await fetch(expires,{redirect:'error',...deadlineToFetch()});
      await expired.body?.cancel();
      assert([401,403].includes(expired.status));
      receipt.expiredDenied=true;
    }
  }finally{
    try {
      if(planned.size)cleanup=await clean();
    }finally{client.destroy();}
  }
  console.info(JSON.stringify({...receipt,deletedSyntheticVersions:cleanup,bucketPrivate:true}));
}

function deadlineToFetch(){return {signal:AbortSignal.timeout(12_000)};}

void main().catch(()=>{
  console.error('Local B2 verification stopped. Check the existing bucket-scoped permissions and the isolated synthetic prefix.');
  process.exitCode=1;
});

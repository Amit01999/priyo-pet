import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { GetBucketAclCommand, GetObjectCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { b2Endpoint, createB2Media, mediaDigest, productionMediaConfiguration } from '../src/db/postgres/application/b2Media.js';
import {readRetainedStorage} from '../src/db/postgres/application/b2Usage.js';
import {b2VerificationPrefix} from '../src/db/postgres/application/b2Preview.js';

async function main() {
  const action=process.argv[2]??'inspect';
  if(!['inspect','verify','verify-expiry'].includes(action)||process.argv.length>3)throw new Error('Choose an approved media check');
  const env=parseEnv(await readFile(new URL('../.env',import.meta.url),'utf8'));
  const configuration=productionMediaConfiguration(env);
  const {client,bucket}=configuration;
  try {
    const acl=await client.send(new GetBucketAclCommand({Bucket:bucket}),{abortSignal:AbortSignal.timeout(8000)});
    if(!acl.Grants?.length||acl.Grants.some(grant=>grant.Grantee?.Type!=='CanonicalUser'||
      grant.Grantee.ID!==acl.Owner?.ID||grant.Permission!=='FULL_CONTROL'))throw new Error('Bucket privacy could not be verified');
    if(action==='inspect'){
      console.info(JSON.stringify({bucket,privateBucket:true,scope:'read-only',...(await readRetainedStorage(client,bucket))}));
      return;
    }
    const store=createB2Media(configuration);
    const key=(action==='verify-expiry'?b2VerificationPrefix:'verification/round94/')+randomUUID()+'.png';
    const synthetic=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJX0AAAAASUVORK5CYII=','base64');
    const put=await store.put(key,synthetic,'image/png');
    let unsignedDenied=false;
    let signedIntegrity=false;
    let expiredDenied:boolean|undefined;
    try {
      await store.read(key,{bytes:synthetic.length,checksum:mediaDigest(synthetic)});
      const anonymous=await fetch(b2Endpoint+'/'+bucket+'/'+key,{redirect:'error',signal:AbortSignal.timeout(8000)});
      unsignedDenied=[401,403,404].includes(anonymous.status);
      await anonymous.body?.cancel();
      const url=await getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn:45});
      const signed=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
      signedIntegrity=signed.ok&&mediaDigest(Buffer.from(await signed.arrayBuffer()))===mediaDigest(synthetic);
      if(!unsignedDenied||!signedIntegrity)throw new Error('Public isolation or signed integrity check failed');
      if(action==='verify-expiry'){
        await delay(47_000);
        const expired=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
        expiredDenied=[401,403,404].includes(expired.status);
        await expired.body?.cancel();
        if(!expiredDenied)throw new Error('An expired signed URL remained usable');
      }
    } finally { await store.remove(put); }
    const usage=await client.send(new ListObjectVersionsCommand({Bucket:bucket,MaxKeys:1000}),{abortSignal:AbortSignal.timeout(8000)}).catch(()=>undefined);
    console.info(JSON.stringify({bucket,privateBucket:true,unsignedDenied,signedIntegrity,expiredDenied,syntheticCleaned:true,seconds:45,
      usageBytes:usage&&!usage.IsTruncated?usage.Versions?.reduce((total,row)=>total+(row.Size??0),0)??0:null}));
  } finally {client.destroy();}
}

void main().catch(error=>{
  const code=typeof error?.name==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,45}$/.test(error.name)?error.name:undefined;
  console.error(JSON.stringify({message:'B2 verification stopped. Check the bucket key scope, permissions and private ACL.',code}));
  process.exitCode=1;
});

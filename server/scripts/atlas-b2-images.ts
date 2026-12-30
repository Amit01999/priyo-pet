import { createHash } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { GetBucketAclCommand } from '@aws-sdk/client-s3';
import { v2 as cloudinary } from 'cloudinary';
import { z } from 'zod';
import { createB2Media, digest, imageId, imageKey, imageTypes, maxImageBytes, mediaDigest, optimizePublicImage,originalImageKey,
  productionMediaConfiguration } from '../src/db/postgres/application/b2Media.js';
import type { AtlasData } from './atlas-conversion.js';

const rendition=z.object({bytes:z.number().int().positive().max(maxImageBytes),sha256:digest,version:z.string().optional()}).strict();
const mapping=z.object({sourceUrl:z.string().url().max(2048),publicId:z.string().min(1).max(300),id:imageId,sourceSha256:digest,
  original:rendition.extend({type:imageTypes}).optional(),
  variants:z.object({'480':rendition,'1280':rendition}).strict()}).strict();
const manifest=z.object({archiveSha256:digest,images:z.array(mapping).max(10000)}).strict();
const widths=['480','1280'] as const;
export type AtlasB2Map=z.infer<typeof manifest>;

export function atlasImageReferences(data:AtlasData) {
  const urls=new Set<string>();
  const add=(url:unknown)=>{if(typeof url==='string'&&url.length<=2048)urls.add(url);};
  for(const product of data.products)if(Array.isArray(product.images))product.images.forEach(add);
  for(const order of data.orders)if(Array.isArray(order.items))for(const item of order.items)add(item?.image);
  for(const asset of data.productimageassets)if(asset.state!=='Removed')add(asset.url);
  return urls;
}

export function cloudinaryImageReference(source:string,cloud:string) {
  try {
    const url=new URL(source);
    if(url.origin!=='https://res.cloudinary.com'||url.search||url.hash||url.username||url.password)return;
    const prefix='/'+cloud+'/image/upload/';
    if(!url.pathname.startsWith(prefix))return;
    const parts=decodeURIComponent(url.pathname.slice(prefix.length)).split('/');
    const version=parts.findIndex(part=>/^v\d+$/.test(part));
    if(version>=0)parts.splice(0,version+1);
    const path=parts.join('/');
    return /^([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\.(?:jpe?g|png|webp)$/i.exec(path)?.[1];
  } catch { return undefined; }
}

function stableId(url:string,checksum:string) {
  const bytes=createHash('sha256').update(JSON.stringify([url,checksum])).digest().subarray(0,16);
  bytes[6]=(bytes[6]&0x0f)|0x50;
  bytes[8]=(bytes[8]&0x3f)|0x80;
  const value=bytes.toString('hex');
  return [value.slice(0,8),value.slice(8,12),value.slice(12,16),value.slice(16,20),value.slice(20)].join('-');
}

async function sourceImage(url:string) {
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12_000)});
  if(!response.body)throw new Error('Image unavailable');
  const reader=response.body.getReader();
  try {
    if(!response.ok||Number(response.headers.get('content-length'))>maxImageBytes)throw new Error('Image unavailable');
    const type=imageTypes.parse(response.headers.get('content-type')?.split(';')[0]);
    const chunks:Uint8Array[]=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>maxImageBytes)throw new Error('Source exceeds the image size limit');
      chunks.push(value);
    }
    return {type,bytes:Buffer.concat(chunks,size)};
  } finally { await reader.cancel().catch(()=>{}); }
}

export function validateAtlasB2Map(input:unknown,archiveSha256:string,data:AtlasData) {
  const plan=manifest.parse(input);
  const source=atlasImageReferences(data);
  if(plan.archiveSha256!==archiveSha256||new Set(plan.images.map(row=>row.sourceUrl)).size!==plan.images.length||
    new Set(plan.images.map(row=>row.id)).size!==plan.images.length||plan.images.some(row=>!source.has(row.sourceUrl)||
      row.id!==stableId(row.sourceUrl,row.variants['1280'].sha256)||
      (row.original&&row.original.sha256!==row.sourceSha256)))throw new Error('Image evidence does not match this archive');
  return plan;
}

export async function approvedAtlasB2Map(archiveSha256:string,data:AtlasData) {
  const review=process.env.PRIYOPET_ATLAS_B2_REVIEW;
  const hash=process.env.PRIYOPET_ATLAS_B2_MAP_SHA256;
  if(!review&&!hash)return;
  if(!/^(?:restored|direct)-[a-zA-Z0-9]{6}$/.test(review??'')||!digest.safeParse(hash).success)throw new Error('Select digest-bound media evidence');
  const root=await realpath(resolve('postgres.local','atlas-round93'));
  const dir=await realpath(join(root,review!));
  if(dirname(dir)!==root)throw new Error('Media review is outside the protected archive directory');
  const file=join(dir,'b2-image-map.json');
  if(await realpath(file)!==file)throw new Error('Unexpected media review file');
  const bytes=await readFile(file);
  if(mediaDigest(bytes)!==hash)throw new Error('Media review digest changed');
  const plan=validateAtlasB2Map(JSON.parse(bytes.toString('utf8')),archiveSha256,data);
  const env=parseEnv(await readFile(new URL('../.env',import.meta.url),'utf8'));
  const config=productionMediaConfiguration(env);
  const store=createB2Media(config);
  try {
    for(const image of plan.images){
      if(image.original){
        const original=await store.read(originalImageKey(image.id),{bytes:image.original.bytes,checksum:image.original.sha256,version:image.original.version});
        if(original.type!==image.original.type)throw new Error('Original media type differs from its archive evidence');
      }
      for(const width of widths){
        const variant=image.variants[width];
        await store.read(imageKey(image.id,width),{bytes:variant.bytes,checksum:variant.sha256,version:variant.version});
      }
    }
  } finally {config.client.destroy();}
  return {plan,hash};
}

export async function copyAtlasB2Images(data:AtlasData,archiveSha256:string,folder:string,write:boolean) {
  const env=parseEnv(await readFile(new URL('../.env',import.meta.url),'utf8'));
  const name=z.string().regex(/^[a-z0-9_-]+$/i).parse(env.CLOUDINARY_CLOUD_NAME);
  if(!env.CLOUDINARY_API_KEY||!env.CLOUDINARY_API_SECRET)throw new Error('Cloudinary lookup credentials are unavailable');
  cloudinary.config({cloud_name:name,api_key:env.CLOUDINARY_API_KEY,api_secret:env.CLOUDINARY_API_SECRET,secure:true});
  const config=productionMediaConfiguration(env);
  const s3=createB2Media(config);
  const images:AtlasB2Map['images']=[];
  const findings:{sourceUrl:string;status:string}[]=[];
  let verified=0;
  async function copy(key:string,data:Buffer,type:string) {
    const expected={bytes:data.length,checksum:mediaDigest(data)};
    let existing;
    try { existing=await s3.head(key); }
    catch(error){if((error as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode!==404)throw error;}
    if(existing&&(existing.bytes!==expected.bytes||existing.checksum!==expected.checksum||existing.type!==type))
      throw new Error('An existing media object has conflicting contents');
    const object=existing??await s3.put(key,data,type);
    if(!object.version||object.version==='null')throw new Error('The migrated media version is unavailable');
    await s3.read(key,{...expected,version:object.version});
    return {bytes:expected.bytes,sha256:expected.checksum,version:object.version};
  }
  try {
    const acl=await config.client.send(new GetBucketAclCommand({Bucket:config.bucket}),{abortSignal:AbortSignal.timeout(8000)});
    if(!acl.Grants?.length||acl.Grants.some(grant=>grant.Grantee?.Type!=='CanonicalUser'||
      grant.Grantee.ID!==acl.Owner?.ID||grant.Permission!=='FULL_CONTROL'))throw new Error('Bucket privacy could not be verified');
    for(const sourceUrl of atlasImageReferences(data)){
      const publicId=cloudinaryImageReference(sourceUrl,name);
      if(!publicId){findings.push({sourceUrl,status:'different_account_or_unsupported_url'});continue;}
      let resource;
      try { resource=await cloudinary.api.resource(publicId,{resource_type:'image',type:'upload',timeout:8000}); }
      catch(error){
        const code=Number((error as {http_code?:number})?.http_code);
        findings.push({sourceUrl,status:code===404?'source_missing':code===401||code===403?'cloudinary_access_denied':'lookup_unavailable'});
        continue;
      }
      if(resource.public_id!==publicId||resource.resource_type!=='image'||resource.type!=='upload'||
        cloudinaryImageReference(resource.secure_url??'',name)!==publicId){findings.push({sourceUrl,status:'identity_unconfirmed'});continue;}
      verified++;
      if(!write)continue;
      let source:Awaited<ReturnType<typeof sourceImage>>;
      let variants:Awaited<ReturnType<typeof optimizePublicImage>>;
      try { source=await sourceImage(sourceUrl);variants=await optimizePublicImage(source.bytes,source.type); }
      catch { findings.push({sourceUrl,status:'source_download_or_image_validation_failed'});continue; }
      const id=stableId(sourceUrl,variants['1280'].sha256);
      const stored={} as AtlasB2Map['images'][number]['variants'];
      const original=await copy(originalImageKey(id),source.bytes,source.type);
      for(const width of widths){
        stored[width]=await copy(imageKey(id,width),variants[width].data,'image/webp');
      }
      images.push({sourceUrl,publicId,id,sourceSha256:original.sha256,original:{...original,type:source.type},variants:stored});
    }
    if(write)await writeFile(join(folder,'b2-image-map.json'),JSON.stringify(validateAtlasB2Map({archiveSha256,images},archiveSha256,data),null,2),{flag:'wx',mode:0o600});
    await writeFile(join(folder,write?'b2-image-review.json':'b2-image-discovery.json'),JSON.stringify({archiveSha256,findings},null,2),{flag:'wx',mode:0o600});
    const reasons:Record<string,number>={};
    for(const row of findings)reasons[row.status]=(reasons[row.status]??0)+1;
    return {references:atlasImageReferences(data).size,verified,copied:images.length,unresolved:findings.length,reasons,
      originals:images.filter(image=>image.original).length,
      storedBytes:images.reduce((total,image)=>total+(image.original?.bytes??0)+image.variants['480'].bytes+image.variants['1280'].bytes,0)};
  } finally { config.client.destroy(); }
}

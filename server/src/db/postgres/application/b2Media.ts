import { createHash } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { z } from 'zod';
import { isBackblazeProvider, privateUploadConfiguration, readCheckedPrivateObject,type ObjectStorageConfiguration } from './privateUploadStore.js';
export {b2PublicProvider} from '../assets/providerNames.js';

export const b2Bucket='priyopet-medical-production';
export const b2Region='us-east-005';
export const b2Endpoint='https://s3.us-east-005.backblazeb2.com';
export const imageId=z.string().uuid();
export const digest=z.string().regex(/^[a-f0-9]{64}$/);
export const maxImageBytes=4*1024*1024;
export const imageTypes=z.enum(['image/jpeg','image/png','image/webp']);
export const imageWidth=z.enum(['480','1280']);
export type ImageWidth=z.infer<typeof imageWidth>;
export const mediaDigest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const formats={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'} as const;

export function productionMediaConfiguration(env:NodeJS.ProcessEnv) {
  if(!isBackblazeProvider(env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER)||env.PRIYOPET_PRIVATE_UPLOAD_BUCKET!==b2Bucket||
    env.PRIYOPET_PRIVATE_UPLOAD_REGION!==b2Region||env.PRIYOPET_PRIVATE_UPLOAD_ENDPOINT!==b2Endpoint)
    throw new Error('Use the commissioned private PriyoPet bucket and endpoint');
  return privateUploadConfiguration(env,'production');
}

export function imageKey(id:string,width:ImageWidth) {
  return `public-assets/product/${imageId.parse(id)}/${imageWidth.parse(width)}.webp`;
}

export function originalImageKey(id:string) {
  return `originals/product/${imageId.parse(id)}`;
}

export async function optimizePublicImage(input:Buffer,mime:string) {
  if(!input.length||input.length>maxImageBytes)throw new Error('Image size is outside its approved limit');
  const type=imageTypes.parse(mime);
  const source=sharp(input,{limitInputPixels:24_000_000,failOn:'error',animated:false});
  const metadata=await source.metadata();
  if(metadata.format!==formats[type]||!metadata.width||!metadata.height||(metadata.pages??1)>1)
    throw new Error('Image content does not match an accepted static image');
  const encode=async(width:number)=>{
    const data=await source.clone().rotate().resize({width,height:width,fit:'inside',withoutEnlargement:true})
      .webp({quality:82}).toBuffer();
    if(!data.length||data.length>maxImageBytes)throw new Error('Optimized image is outside its approved limit');
    return {data,sha256:mediaDigest(data),bytes:data.length};
  };
  // Process the two bounded renditions sequentially to limit peak native memory.
  return {'480':await encode(480),'1280':await encode(1280)};
}

type StoredVersion={key:string;version?:string};

export function createB2Media({client,bucket,prefix=''}:ObjectStorageConfiguration) {
  const target=(key:string)=>({Bucket:bucket,Key:prefix+key});
  function metadata(response:{ContentLength?:number;ContentType?:string;Metadata?:Record<string,string>}) {
    return {bytes:z.number().int().min(1).max(maxImageBytes).parse(response.ContentLength),
      type:imageTypes.parse(response.ContentType),checksum:digest.parse(response.Metadata?.sha256),
      proof:response.Metadata?.proof,owner:response.Metadata?.owner};
  }
  async function put(key:string,data:Buffer,type:string,labels:Record<string,string>={}):Promise<StoredVersion> {
    const response=await client.send(new PutObjectCommand({...target(key),Body:data,ContentLength:data.length,ContentType:type,
      Metadata:{...labels,sha256:mediaDigest(data)}}),{abortSignal:AbortSignal.timeout(10_000)});
    return {key,version:response.VersionId};
  }
  async function head(key:string) {
    const response=await client.send(new HeadObjectCommand(target(key)),{abortSignal:AbortSignal.timeout(5000)});
    return {...metadata(response),version:response.VersionId};
  }
  async function read(key:string,expected?:{bytes:number;checksum:string;version?:string}) {
    const response=await client.send(new GetObjectCommand({...target(key),...(expected?.version?{VersionId:expected.version}:{})}),
      {abortSignal:AbortSignal.timeout(8000)});
    let verified:ReturnType<typeof metadata>;
    try {
      verified=metadata(response);
      if(expected&&(verified.bytes!==expected.bytes||verified.checksum!==expected.checksum))throw new Error('Image integrity mismatch');
      if(expected?.version&&response.VersionId!==expected.version)throw new Error('Image version mismatch');
    } catch(error) {
      if(response.Body&&'destroy' in response.Body)response.Body.destroy();
      throw error;
    }
    return {...verified,data:await readCheckedPrivateObject(response,verified,verified.type)};
  }
  async function remove({key,version}:StoredVersion) {
    if(!version||version==='null')throw new Error('An exact private object version is required for cleanup');
    await client.send(new DeleteObjectCommand({...target(key),VersionId:version}),{abortSignal:AbortSignal.timeout(5000)});
  }
  return {put,head,read,remove};
}

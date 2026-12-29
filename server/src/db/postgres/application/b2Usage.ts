import { ListObjectVersionsCommand, type S3Client } from '@aws-sdk/client-s3';

const allowance=10_000_000_000;
export type StorageUsage={status:'available'|'partial'|'unavailable';retainedBytes:number|null;allowanceBytes:number;
  warning:70|85|95|null;versions:number;checkedAt:string|null};

export function classifyStorageBytes(bytes:number):StorageUsage['warning'] {
  if(bytes>=allowance*0.95)return 95;
  if(bytes>=allowance*0.85)return 85;
  if(bytes>=allowance*0.70)return 70;
  return null;
}

export const unavailableStorage:StorageUsage={status:'unavailable',retainedBytes:null,allowanceBytes:allowance,
  warning:null,versions:0,checkedAt:null};

export async function readRetainedStorage(client:Pick<S3Client,'send'>,bucket:string):Promise<StorageUsage> {
  const signal=AbortSignal.timeout(6500);
  let bytes=0;
  let versions=0;
  let key:string|undefined;
  let version:string|undefined;
  let complete=false;
  let pages=0;
  try {
    for(;pages<12;pages++){
      const page=await client.send(new ListObjectVersionsCommand({Bucket:bucket,MaxKeys:1000,KeyMarker:key,VersionIdMarker:version}),{abortSignal:signal});
      for(const item of page.Versions??[]){
        versions++;
        bytes+=item.Size??0;
      }
      if(!page.IsTruncated){complete=true;break;}
      if(!page.NextKeyMarker||(page.NextKeyMarker===key&&page.NextVersionIdMarker===version))break;
      key=page.NextKeyMarker;
      version=page.NextVersionIdMarker;
    }
  } catch {
    if(!pages)return unavailableStorage;
  }
  return {status:complete?'available':'partial',retainedBytes:bytes,allowanceBytes:allowance,warning:classifyStorageBytes(bytes),
    versions,checkedAt:new Date().toISOString()};
}

export function cachedStorageUsage(client:Pick<S3Client,'send'>,bucket:string) {
  let current:Promise<StorageUsage>|undefined;
  let expires=0;
  return ()=>{
    if(!current||Date.now()>expires){
      expires=Date.now()+300_000;
      current=readRetainedStorage(client,bucket);
    }
    return current;
  };
}

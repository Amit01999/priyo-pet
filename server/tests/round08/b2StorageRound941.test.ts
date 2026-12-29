import type { S3Client } from '@aws-sdk/client-s3';
import { expect,it,vi } from 'vitest';
import { b2Bucket,b2Endpoint,originalImageKey } from '../../src/db/postgres/application/b2Media.js';
import { b2VerificationPrefix,validateB2PreviewAuthorization } from '../../src/db/postgres/application/b2Preview.js';
import { classifyStorageBytes,readRetainedStorage } from '../../src/db/postgres/application/b2Usage.js';

it('requires temporary Preview storage access within the isolated verification prefix',()=>{
  const now=Date.now();
  const access={buckets:[{name:b2Bucket}],namePrefix:b2VerificationPrefix,
    capabilities:['listFiles','readFiles','writeFiles','deleteFiles']};
  const receipt=(allowed=access,expiry=now+3600_000)=>({applicationKeyExpirationTimestamp:expiry,
    apiInfo:{storageApi:{s3ApiUrl:b2Endpoint,allowed}}});
  expect(()=>validateB2PreviewAuthorization(receipt(),now)).not.toThrow();
  expect(()=>validateB2PreviewAuthorization(receipt({...access,namePrefix:''}),now)).toThrow();
  expect(()=>validateB2PreviewAuthorization(receipt({...access,capabilities:[...access.capabilities,'writeKeys']}),now)).toThrow();
  expect(()=>validateB2PreviewAuthorization(receipt(access,now-1),now)).toThrow();
  expect(originalImageKey('94cf980a-a311-4035-b6b5-87aa1903320e')).toMatch(/^originals\/product\//);
});

it('includes older object versions in the 70, 85 and 95 percent warnings',async()=>{
  const send=vi.fn().mockResolvedValueOnce({Versions:[{Size:6_000_000_000}],IsTruncated:true,NextKeyMarker:'next',NextVersionIdMarker:'version'})
    .mockResolvedValueOnce({Versions:[{Size:2_500_000_000}],IsTruncated:false});
  const result=await readRetainedStorage({send} as unknown as Pick<S3Client,'send'>,b2Bucket);
  expect(result).toMatchObject({status:'available',versions:2,retainedBytes:8_500_000_000,warning:85});
  expect(send.mock.calls[1][0].input).toMatchObject({KeyMarker:'next',VersionIdMarker:'version'});
  expect([0,7_000_000_000,8_500_000_000,9_500_000_000].map(classifyStorageBytes)).toEqual([null,70,85,95]);
});

import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import type {GetObjectCommandOutput} from '@aws-sdk/client-s3';
import {describe,expect,it,vi} from 'vitest';
import {configuredPrivateUploads,privateUploadConfiguration,readCheckedPrivateObject} from '../../src/db/postgres/application/privateUploadStore.js';
import {createB2PrivateObjects} from '../../src/db/postgres/application/privateObjects.js';

const env={PRIYOPET_PRIVATE_UPLOAD_PROVIDER:'b2',PRIYOPET_PRIVATE_UPLOADS_APPROVED:'1',PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED:'1',
  PRIYOPET_PRIVATE_UPLOAD_BUCKET:'priyopet-medical-staging',PRIYOPET_PRIVATE_UPLOAD_REGION:'us-east-005',
  PRIYOPET_PRIVATE_UPLOAD_ENDPOINT:'https://s3.us-east-005.backblazeb2.com',PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY:'fixture-access-key',
  PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY:'generated-local-fixture-secret-key'};
const png=Buffer.from('89504e470d0a1a0a','hex');
const fixture={id:randomUUID(),media_type:'image/png',bytes:png.length,checksum:createHash('sha256').update(png).digest('hex')};

describe('Backblaze private storage adapter',()=>{
  it('signs only the scoped private bucket and the specified method, object, length and metadata',async()=>{
    expect(configuredPrivateUploads({...env,PRIYOPET_PRIVATE_UPLOADS_APPROVED:'0'},'staging')).toBeUndefined();
    expect(()=>configuredPrivateUploads(env,'production')).toThrow();
    expect(()=>configuredPrivateUploads({...env,PRIYOPET_PRIVATE_UPLOAD_ENDPOINT:'https://example.test'},'staging')).toThrow();
    const grant=await configuredPrivateUploads(env,'staging')!.grant(fixture);
    const url=new URL(grant.url);
    expect(url.origin).toBe(env.PRIYOPET_PRIVATE_UPLOAD_ENDPOINT);
    expect(url.pathname).toBe('/priyopet-medical-staging/temporary-uploads/'+fixture.id);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host;x-amz-meta-sha256');
    expect(grant.headers).toEqual({'Content-Type':fixture.media_type,'x-amz-meta-sha256':fixture.checksum});
  });

  it('signs only the verified attachment version on the final private prefix',async()=>{
    const config=privateUploadConfiguration(env,'staging');
    const object=(body=png,version:string|undefined='fixture-version')=>({
      Body:Readable.from([body]),ContentLength:png.length,ContentType:fixture.media_type,VersionId:version,$metadata:{},
    });
    const read=vi.spyOn(config.client,'send').mockImplementation(async()=>object());
    try {
      const store=createB2PrivateObjects(config,'b2-staging');
      const link=new URL(await store.signedDownload!(fixture.id,'image/png','sample.png',fixture));
      expect(link.pathname).toBe('/priyopet-medical-staging/attachments/'+fixture.id);
      expect(link.searchParams.get('X-Amz-Expires')).toBe('45');
      expect(link.searchParams.get('response-cache-control')).toBe('private, no-store');
      expect(link.searchParams.get('versionId')).toBe('fixture-version');
      read.mockImplementation(async()=>object(Buffer.alloc(png.length)));
      await expect(store.signedDownload!(fixture.id,'image/png','sample.png',fixture)).rejects.toThrow('digest');
      read.mockImplementation(async()=>object(png,''));
      await expect(store.signedDownload!(fixture.id,'image/png','sample.png',fixture)).rejects.toThrow('version');
    } finally {
      config.client.destroy();
    }
  });

  it('rejects object body corruption and oversize content even when declared metadata is unchanged',async()=>{
    const response=(buffer:Buffer)=>({Body:Readable.from([buffer]),ContentType:fixture.media_type,ContentLength:png.length}) as unknown as GetObjectCommandOutput;
    await expect(readCheckedPrivateObject(response(png),fixture,fixture.media_type)).resolves.toEqual(png);
    await expect(readCheckedPrivateObject(response(Buffer.alloc(png.length)),fixture,fixture.media_type)).rejects.toThrow('digest');
    await expect(readCheckedPrivateObject(response(Buffer.alloc(png.length+1)),fixture,fixture.media_type)).rejects.toThrow('size');
  });
});

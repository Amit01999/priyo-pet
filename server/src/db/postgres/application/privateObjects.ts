import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import type {CommerceRepository} from '../commerce/repository.js';
import {uuid} from './workspaceSupport.js';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isBackblazeProvider, privateUploadConfiguration, readCheckedPrivateObject,type ObjectStorageConfiguration } from './privateUploadStore.js';

const digest=(payload:Buffer)=>createHash('sha256').update(payload).digest('hex');
const config=z.object({origin:z.string().url(),store:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),token:z.string().min(24)});
type Asset={id:string;payload:Buffer;media_type:string;bytes:number};
export type PrivateObjectStore={name:string;put(asset:Asset):Promise<void>;read(id:string,bytes:number,checksum:string):Promise<Buffer>;
  signedDownload?(id:string,mediaType:string,fileName:string,integrity:{bytes:number;checksum:string}):Promise<string>};

export function createPrivateObjects(settings:z.infer<typeof config>) {
  const base=new URL(settings.origin);
  if((base.protocol!=='https:'&&!(base.protocol==='http:'&&base.hostname==='127.0.0.1'))||
    base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw new Error('Invalid private storage gateway origin');
  const url=(id:string)=>new URL('/v1/private-objects/'+settings.store+'/'+uuid.parse(id),base);
  const authorization={Authorization:'Bearer '+settings.token};
  return {
    name:settings.store,
    async put(asset:Asset) {
      const response=await fetch(url(asset.id),{method:'PUT',redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{...authorization,'Content-Type':asset.media_type,'Content-Digest':`sha-256=:${createHash('sha256').update(asset.payload).digest('base64')}:`},
        body:new Uint8Array(asset.payload)});
      await response.body?.cancel();
      if(!response.ok)throw new Error('Private object write rejected');
    },
    async read(id:string,bytes:number,checksum:string) {
      const response=await fetch(url(id),{redirect:'error',signal:AbortSignal.timeout(6000),headers:authorization});
      if(!response.ok||!response.body){await response.body?.cancel();throw new Error('Private object is unavailable');}
      const reader=response.body.getReader();
      const payload=Buffer.alloc(bytes);
      let offset=0;
      try {
        for(;;) {
          const {value,done}=await reader.read();
          if(done)break;
          if(!value||offset+value.length>bytes)throw new Error('Private object contains an unexpected number of bytes');
          payload.set(value,offset);
          offset+=value.length;
        }
      } finally { await reader.cancel().catch(()=>undefined); }
      if(offset!==bytes||digest(payload)!==checksum)throw new Error('Private object content did not match its manifest');
      return payload;
    },
  };
}

export function configuredPrivateObjects(env=process.env, profile?:'staging'|'production'):PrivateObjectStore|null {
  if(env.PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED!=='1')return null;
  if(isBackblazeProvider(env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER)) {
    const namespace=z.enum(['staging','production']).parse(profile??env.PRIYOPET_RELEASE_PROFILE);
    return createB2PrivateObjects(privateUploadConfiguration(env,namespace),'b2-'+namespace);
  }
  return createPrivateObjects(config.parse({origin:env.PRIYOPET_SQL_PRIVATE_OBJECT_ORIGIN,
    store:env.PRIYOPET_SQL_PRIVATE_OBJECT_STORE,token:env.PRIYOPET_SQL_PRIVATE_OBJECT_TOKEN}));
}

export function createB2PrivateObjects({bucket,client,prefix=''}:ObjectStorageConfiguration,name:string):PrivateObjectStore {
    const target=(id:string)=>({Bucket:bucket,Key:prefix+'attachments/'+uuid.parse(id)});
    const deadline=()=>({abortSignal:AbortSignal.timeout(8000)});
    return {name,
      async put(asset) {
        await client.send(new PutObjectCommand({...target(asset.id),Body:asset.payload,ContentType:asset.media_type,
          ContentLength:asset.bytes,CacheControl:'private, no-store', Metadata:{sha256:digest(asset.payload)}}),deadline());
      },
      async read(id,bytes,checksum) {
        return readCheckedPrivateObject(await client.send(new GetObjectCommand(target(id)),deadline()),{bytes,checksum});
      },
      async signedDownload(id,mediaType,fileName,integrity) {
        const object=await client.send(new GetObjectCommand(target(id)),deadline());
        await readCheckedPrivateObject(object,integrity,mediaType);
        if(!object.VersionId||object.VersionId==='null') throw new Error('Private attachment version is unavailable');
        return getSignedUrl(client,new GetObjectCommand({...target(id),VersionId:object.VersionId,ResponseContentType:mediaType,
          ResponseContentDisposition:`attachment; filename="${fileName}"`,ResponseCacheControl:'private, no-store'}),{expiresIn:45});
      },
    };
}

export async function synchronizePrivateObjects(repository:CommerceRepository,store:PrivateObjectStore,limit=12) {
  const {rows}=await repository.read(tx=>tx.db.execute<{id:string}>(sql`SELECT f.id FROM priyopet_workspace.private_files f
    WHERE f.removed_at IS NULL AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.private_object_copies x
      WHERE x.file_id=f.id AND store=${store.name})
    AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.private_object_attempts x
      WHERE x.file_id=f.id AND x.store=${store.name} AND x.available_at>now()) ORDER BY f.uploaded_at,f.id LIMIT ${limit}`));
  let transferred=0;
  let failures=0;
  for(const {id} of rows) {
    const leased=await repository.transact(tx=>tx.db.execute(sql`INSERT INTO priyopet_workspace.private_object_attempts(file_id,store,available_at)
      SELECT id,${store.name},now()+interval '2 minutes' FROM priyopet_workspace.private_files WHERE id=${id} AND removed_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.private_object_copies c WHERE c.file_id=${id} AND c.store=${store.name})
      ON CONFLICT(file_id,store) DO UPDATE SET available_at=excluded.available_at
      WHERE priyopet_workspace.private_object_attempts.available_at<=now() RETURNING file_id`));
    if(!leased.rows.length)continue;
    try {
      const selected=await repository.read(tx=>tx.db.execute<Asset>(sql`SELECT id,payload,media_type,bytes FROM priyopet_workspace.private_files
        WHERE id=${id} AND removed_at IS NULL`));
      const asset=selected.rows[0];
      if(!asset)continue;
      const checksum=digest(asset.payload);
      await store.put(asset);
      await store.read(id,asset.bytes,checksum);
      await repository.transact(async tx=>{
        await tx.db.execute(sql`INSERT INTO priyopet_workspace.private_object_copies(file_id,store,content_digest)
          VALUES(${id},${store.name},${checksum}) ON CONFLICT DO NOTHING`);
        await tx.db.execute(sql`DELETE FROM priyopet_workspace.private_object_attempts WHERE file_id=${id} AND store=${store.name}`);
      });
      transferred++;
    } catch {
      failures++;
      await repository.transact(tx=>tx.db.execute(sql`UPDATE priyopet_workspace.private_object_attempts
        SET available_at=now()+make_interval(mins=>least(240,5*(failure_count+1))),failure_count=least(100,failure_count+1)
        WHERE file_id=${id} AND store=${store.name}`));
    }
  }
  if(failures)throw new Error('One or more protected attachments need storage retry');
  return transferred;
}

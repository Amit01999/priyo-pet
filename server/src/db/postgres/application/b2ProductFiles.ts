import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { sql } from 'drizzle-orm';
import { BadRequest, NotFound } from '../../../errors/httpErrors.js';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import { generateOpaqueToken, hashToken } from '../../../utils/tokens.js';
import type { CommerceRepository, CommerceSession } from '../commerce/repository.js';
import { b2PublicProvider, createB2Media, imageId, imageKey, imageWidth, mediaDigest, optimizePublicImage, originalImageKey, productionMediaConfiguration } from './b2Media.js';
import { cachedStorageUsage } from './b2Usage.js';

const path='/b2-images/';
const missing=(error:unknown)=>[404].includes((error as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode??0);
const proofShape=/^([0-9a-f-]{36})\.([0-9a-f]{64})$/;
const widths=['480','1280'] as const;

export function b2ProductFiles(repository:CommerceRepository,origin:string,store:ReturnType<typeof createB2Media>) {
  const router=Router();
  router.get(path+':id',asyncHandler(async (req,res)=>{
    const id=imageId.safeParse(req.params.id);
    const width=imageWidth.safeParse(req.query.width??'1280');
    if(!id.success||!width.success)throw NotFound();
    const asset=await repository.read(async tx=>(await tx.db.execute<{bytes:string;checksum:string;version:string|null}>(sql`
      SELECT size_bytes::text AS bytes,content_hash AS checksum,object_version AS version FROM priyopet_files.assets
      WHERE provider=${b2PublicProvider} AND provider_key=${id.data} AND purpose='product' AND visibility='public'
        AND state='Available' AND ownership='attested'`)).rows[0]);
    if(!asset)throw NotFound();
    const item=await store.read(imageKey(id.data,width.data),width.data==='1280'?
      {bytes:Number(asset.bytes),checksum:asset.checksum,version:asset.version??undefined}:undefined);
    if(item.type!=='image/webp')throw NotFound();
    res.set({'Content-Type':item.type,'Cache-Control':'public, max-age=60, s-maxage=300',
      'Cross-Origin-Resource-Policy':'same-site','X-Content-Type-Options':'nosniff',ETag:'"'+item.checksum+'"'});
    res.send(item.data);
  }));
  async function present(key:string) {
    try {return await store.head(key);} catch(error) {if(!missing(error))throw error; return undefined;}
  }
  return {router,mediaOrigin:origin,readLogo:async(id:string,integrity:{bytes:number;checksum:string})=>
    (await store.read(imageKey(id,'1280'),integrity)).data,provider:{
    name:b2PublicProvider,
    async stageUpload(file:Express.Multer.File,actor:CommerceSession) {
      const variants=await optimizePublicImage(file.buffer,file.mimetype)
        .catch(()=>{throw BadRequest('Upload a supported, static JPEG, PNG or WebP image');});
      const id=randomUUID();
      const secret=generateOpaqueToken();
      const pending=[];
      try {
        const source=originalImageKey(id);
        pending.push(await store.put(source,file.buffer,file.mimetype));
        await store.read(source,{bytes:file.buffer.length,checksum:mediaDigest(file.buffer)});
        for(const width of widths){
          const key=imageKey(id,width);
          const asset=variants[width];
          pending.push(await store.put(key,asset.data,'image/webp',{proof:hashToken(secret),owner:actor.accountId}));
          await store.read(key,{bytes:asset.bytes,checksum:asset.sha256});
        }
      } catch(error) {
        await Promise.allSettled(pending.map(item=>store.remove(item)));
        throw error;
      }
      return id+'.'+secret;
    },
    async confirmDraft(token:string,actor:string) {
      const match=proofShape.exec(token);
      if(!match||!imageId.safeParse(match[1]).success)return;
      const key=imageKey(match[1],'1280');
      const product=await present(key);
      if(!product||product.owner!==actor||!/^[a-f0-9]{64}$/.test(product.proof??'')||
        !timingSafeEqual(Buffer.from(product.proof!,'hex'),Buffer.from(hashToken(match[2]),'hex')))return;
      return {provider:b2PublicProvider,publicId:match[1],url:origin+'/api/files'+path+match[1],contentType:product.type,
        bytes:product.bytes,checksum:product.checksum,version:product.version};
    },
    async remove(asset:{provider:string;key:string}) {
      if(asset.provider!==b2PublicProvider||!imageId.safeParse(asset.key).success)return 'failed' as const;
      let removed=false;
      for(const key of [originalImageKey(asset.key),...widths.map(width=>imageKey(asset.key,width))]){
        const item=await present(key);
        if(item){await store.remove({key,version:item.version});removed=true;}
      }
      return removed?'removed' as const:'absent' as const;
    },
    async presence(asset:{provider:string;key:string}) {
      if(asset.provider!==b2PublicProvider||!imageId.safeParse(asset.key).success)return 'unknown' as const;
      for(const key of [originalImageKey(asset.key),...widths.map(width=>imageKey(asset.key,width))])if(await present(key))return 'present' as const;
      return 'absent' as const;
    },
  }};
}

export function approvedB2ProductFiles(repository:CommerceRepository,origin:string,env:NodeJS.ProcessEnv) {
  if(env.PRIYOPET_B2_PUBLIC_IMAGES_APPROVED!=='1')return;
  const config=productionMediaConfiguration(env);
  return {...b2ProductFiles(repository,origin,createB2Media(config)),usage:cachedStorageUsage(config.client,config.bucket)};
}

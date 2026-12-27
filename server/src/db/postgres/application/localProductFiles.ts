import { Router, type RequestHandler } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, NotFound } from '../../../errors/httpErrors.js';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import { generateOpaqueToken, hashToken } from '../../../utils/tokens.js';
import type { CommerceRepository, CommerceSession } from '../commerce/repository.js';

const providerName = 'priyopet-local-product';
const pdfSafeTypes = ['image/png', 'image/jpeg', 'image/webp'];

function isImage(type:string, data:Buffer) {
  if (type==='image/png') return data.subarray(0,8).toString('hex')==='89504e470d0a1a0a';
  if (type==='image/jpeg') return data.subarray(0,3).toString('hex')==='ffd8ff';
  return type==='image/webp' && data.subarray(0,4).toString()==='RIFF' && data.subarray(8,12).toString()==='WEBP';
}

export function localProductFiles(repository:CommerceRepository,mediaOrigin='http://127.0.0.1:4406') {
  const path = '/product-images/';
  const url = (key:string) => mediaOrigin+'/api/files'+path+key;
  const router=Router();
  const serve:RequestHandler = asyncHandler(async (req,res)=>{
    const parsed=z.string().uuid().safeParse(req.params.id);
    if (!parsed.success) throw NotFound();
    const item=await repository.read(async ({db}) => (await db.execute<{ media_type:string; payload:Buffer }>(sql`
      SELECT media_type,payload FROM priyopet_workspace.product_blobs WHERE id=${parsed.data}`)).rows[0]);
    if(!item || !pdfSafeTypes.includes(item.media_type)) throw NotFound();
    res.set({ 'Content-Type':item.media_type, 'Cross-Origin-Resource-Policy':'same-site', 'Cache-Control':'no-store' }).send(item.payload);
  });
  router.get(path+':id', serve);
  return { router, mediaOrigin, provider:{
    name:providerName,
    async stageUpload(file:Express.Multer.File, actor:CommerceSession) {
      if(!file.size || !isImage(file.mimetype,file.buffer)) throw BadRequest('The file content does not match an accepted product image format');
      const proof=generateOpaqueToken();
      await repository.transact(({db})=>db.execute(sql`INSERT INTO priyopet_workspace.product_blobs(owner_id,proof_digest,media_type,bytes,payload)
        VALUES (${actor.accountId},${hashToken(proof)},${file.mimetype},${file.size},${file.buffer})`));
      return proof;
    },
    async confirmDraft(token:string, actor:string) {
      const item=await repository.read(async ({db})=>(await db.execute<{ id:string; media_type:string; bytes:number }>(sql`
        SELECT id,media_type,bytes FROM priyopet_workspace.product_blobs WHERE proof_digest=${hashToken(token)} AND owner_id=${actor}`)).rows[0]);
      return item && { provider:providerName,publicId:item.id,url:url(item.id),contentType:item.media_type,bytes:item.bytes };
    },
    async remove(asset:{provider:string;key:string}) {
      const key=z.string().uuid().safeParse(asset.key);
      if(asset.provider!==providerName || !key.success) return 'failed' as const;
      const result=await repository.transact(({db})=>db.execute(sql`DELETE FROM priyopet_workspace.product_blobs WHERE id=${key.data} RETURNING id`));
      return result.rows.length?'removed' as const:'absent' as const;
    },
    async presence(asset:{provider:string;key:string}) {
      const key=z.string().uuid().safeParse(asset.key);
      if(asset.provider!==providerName||!key.success) return 'unknown' as const;
      const result=await repository.read(({db})=>db.execute(sql`SELECT id FROM priyopet_workspace.product_blobs WHERE id=${key.data}`));
      return result.rows.length?'present' as const:'absent' as const;
    },
  }};
}

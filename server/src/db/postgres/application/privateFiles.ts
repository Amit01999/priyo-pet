import type { Express, RequestHandler } from 'express';
import { sql } from 'drizzle-orm';
import multer from 'multer';
import { z } from 'zod';
import { BadRequest, Conflict } from '../../../errors/httpErrors.js';
import { AppError } from '../../../errors/AppError.js';
import { ERROR_CODES } from '../../../config/constants.js';
import { generateOpaqueToken, hashToken } from '../../../utils/tokens.js';
import { calendarDate } from '../../../validators/primitives.js';
import { assignedPet, visitForDoctor } from './clinic.js';
import { auditWorkspace, clinicians, first, reception, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';
import { configuredPrivateObjects, type PrivateObjectStore } from './privateObjects.js';
import { createHash } from 'node:crypto';
import { attachmentSizeCeiling, medicalMediaTypes, readDocumentSettings } from './documentSettings.js';
import type { PrivateUpload, PrivateUploadStore } from './privateUploadStore.js';

const photoLimit = 5 * 1024 * 1024;
const kinds = z.enum(['pet_photo','laboratory','xray','medical_pdf','consent']);
const fileFields = z.object({ kind: kinds, caption: z.string().trim().max(500).default(''), capturedOn: calendarDate.optional() }).strict();
const uploadIntent = fileFields.extend({
  mediaType: medicalMediaTypes, bytes: z.number().int().positive(), checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
const downloadInput = z.object({token:z.string().regex(/^[a-f\d]{64}$/),transport:z.literal('signed').optional()}).strict();
export const privateFileInputs = {fileFields,uploadIntent,download:downloadInput};
type UploadIntent = PrivateUpload & {kind: z.infer<typeof kinds>; caption: string; captured_on: string | null; completed_at: Date | null};

function validateBlob(buffer: Buffer) {
  const head = buffer.subarray(0,8).toString('hex');
  if (head.startsWith('ffd8ff')) return 'image/jpeg';
  if (head === '89504e470d0a1a0a') return 'image/png';
  if (head.startsWith('255044462d')) return 'application/pdf';
  throw BadRequest('Unsupported file content');
}

function access(ctx: ActionContext, row: { pet_id: string | null; visit_id: string | null }) {
  if (row.pet_id) return assignedPet(ctx,row.pet_id);
  if (ctx.role === 'doctor' && row.visit_id) return visitForDoctor(ctx,row.visit_id);
  throw BadRequest('File is outside the current workspace');
}

function upload(maxBytes: number): RequestHandler {
  const parse = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: maxBytes, fields: 3, fieldSize: 2048 } }).single('file');
  return (req,res,next) => parse(req,res,(error) => {
    if (error) next(BadRequest('Could not read the file or it exceeds the configured limit'));
    else next();
  });
}

export type PrivateFileOptions = { uploadStore?: PrivateUploadStore; serverless?: boolean; objectStore?: PrivateObjectStore|null };

export function mountPrivateFiles(app: Express, api: string, handle: WorkspaceHandler, gate: RequestHandler,
  {uploadStore, serverless, objectStore=undefined}: PrivateFileOptions = {}) {
  const mirror=objectStore===undefined ? (process.env.PRIYOPET_SQL_PRIVATE_OBJECT_READ_APPROVED==='1'?configuredPrivateObjects():null) : objectStore;
  const photoRoles = [...clinicians,...reception];
  const proxyLimit = 4 * 1024 * 1024;
  for (const resource of ['pets','visits'] as const) {
    const photo = resource === 'pets';
    const permissions = photo ? photoRoles : clinicians;
    const field = photo ? sql`pet_id` : sql`visit_id`;
    const path = api + '/' + resource + '/:id/files';
    app.get(path, handle(permissions, async (ctx) => {
      const id = uuid.parse(ctx.req.params.id);
      await access(ctx, photo ? { pet_id:id,visit_id:null } : { pet_id:null,visit_id:id });
      const result = await ctx.tx.db.execute(sql`SELECT id,kind,media_type,bytes,caption,captured_on,uploaded_at
        FROM priyopet_workspace.private_files WHERE ${field}=${id} AND removed_at IS NULL ORDER BY uploaded_at DESC,id`);
      return result.rows;
    }));
    const policyFor = async (ctx:ActionContext,kind: z.infer<typeof kinds>) => {
      if (photo !== (kind === 'pet_photo')) throw BadRequest('Unsupported file class for this record');
      const policy = kind === 'pet_photo' ? { maxBytes: photoLimit, types: ['image/jpeg','image/png'] } :
        (await readDocumentSettings(ctx.tx)).policies[kind];
      if (!policy) throw BadRequest('The clinic has not configured this document class');
      return policy;
    };
    const largest = photo ? photoLimit : attachmentSizeCeiling;
    if (serverless || uploadStore) app.get(path + '/upload-options', handle(permissions, async ctx => {
      const id = uuid.parse(ctx.req.params.id);
      await access(ctx, photo ? {pet_id:id,visit_id:null} : {pet_id:null,visit_id:id});
      const permitted=photo?photoLimit:Math.max(0,...Object.values((await readDocumentSettings(ctx.tx)).policies).map(rule=>rule?.maxBytes??0));
      return {direct:Boolean(uploadStore),proxyMaxBytes:Math.min(permitted,serverless?proxyLimit:permitted)};
    }));
    if (uploadStore) {
      app.post(path + '/upload-intent', gate, handle(permissions, async ctx => {
        const id = uuid.parse(ctx.req.params.id);
        await access(ctx, photo ? {pet_id:id,visit_id:null} : {pet_id:null,visit_id:id});
        const input = uploadIntent.parse(ctx.req.body);
        const policy = await policyFor(ctx,input.kind);
        if (input.bytes > policy.maxBytes || !policy.types.includes(input.mediaType))
          throw BadRequest('Choose a file type and size permitted for this document class');
        await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30929,hashtext(${ctx.actor}))`);
        const open = await first<{ count:number }>(ctx.tx, sql`SELECT count(*)::int AS count
          FROM priyopet_workspace.private_upload_intents WHERE staff_id=${ctx.actor} AND completed_at IS NULL AND expires_at>now()`);
        if (open.count >= 5) throw Conflict('Finish an active upload or wait for it to expire', ERROR_CODES.WORKFLOW_CONFLICT);
        const upload = await first<PrivateUpload>(ctx.tx, sql`
          INSERT INTO priyopet_workspace.private_upload_intents
            (staff_id,${field},kind,media_type,bytes,checksum,caption,captured_on)
          VALUES (${ctx.actor},${id},${input.kind},${input.mediaType},${input.bytes},${input.checksum},${input.caption},${input.capturedOn ?? null})
          RETURNING id,media_type,bytes,checksum`);
        return { id: upload.id, ...await uploadStore.grant(upload) };
      }, 201));
      app.post(path + '/upload-intent/:uploadId/complete', gate, handle(permissions, async ctx => {
        const id = uuid.parse(ctx.req.params.id);
        const uploadId = uuid.parse(ctx.req.params.uploadId);
        await access(ctx, photo ? {pet_id:id,visit_id:null} : {pet_id:null,visit_id:id});
        const row = await first<UploadIntent>(ctx.tx, sql`SELECT id,kind,media_type,bytes,checksum,caption,captured_on,completed_at
          FROM priyopet_workspace.private_upload_intents WHERE id=${uploadId} AND staff_id=${ctx.actor} AND ${field}=${id}
            AND expires_at>now() FOR UPDATE`, 'Upload is unavailable');
        if (row.completed_at) return { id: row.id };
        const policy = await policyFor(ctx,row.kind);
        if (row.bytes > policy.maxBytes || !policy.types.includes(row.media_type)) throw BadRequest('The attachment policy changed');
        let payload: Buffer;
        try {
          payload = await uploadStore.read(row);
        } catch {
          throw BadRequest('The uploaded file is unavailable or failed validation. Check the file and try again.');
        }
        if (validateBlob(payload) !== row.media_type) throw BadRequest('The file content does not match the declared type');
        await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.private_files
          (id,${field},kind,media_type,bytes,payload,caption,captured_on,uploaded_by)
          VALUES (${row.id},${id},${row.kind},${row.media_type},${row.bytes},${payload},${row.caption},${row.captured_on},${ctx.actor})`);
        if(mirror?.signedDownload) {
          const checksum=createHash('sha256').update(payload).digest('hex');
          try {
            await mirror.put({id:row.id,payload,media_type:row.media_type,bytes:row.bytes});
            await mirror.read(row.id,row.bytes,checksum);
          } catch { throw new AppError(503,'Private attachment storage is temporarily unavailable',ERROR_CODES.INTERNAL_ERROR); }
          await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.private_object_copies(file_id,store,content_digest)
            VALUES(${row.id},${mirror.name},${checksum})`);
        }
        await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.private_upload_intents SET completed_at=now() WHERE id=${row.id}`);
        await auditWorkspace(ctx,'file.uploaded','file',row.id);
        return { id: row.id };
      }, 201));
    }
    app.post(path, gate, upload(Math.min(largest, serverless ? proxyLimit : largest)), handle(permissions, async (ctx) => {
      const id = uuid.parse(ctx.req.params.id);
      await access(ctx, photo ? { pet_id:id,visit_id:null } : { pet_id:null,visit_id:id });
      const input = fileFields.parse(ctx.req.body);
      const policy = await policyFor(ctx,input.kind);
      const file = ctx.req.file;
      if (!file || file.size < 1 || file.size > policy.maxBytes) throw BadRequest('Choose a file within the configured limit');
      const type = validateBlob(file.buffer);
      if (type !== file.mimetype || !policy.types.includes(type)) throw BadRequest('The declared file type does not match an accepted type');
      const row = await first<{ id: string }>(ctx.tx, sql`
        INSERT INTO priyopet_workspace.private_files(${field},kind,media_type,bytes,payload,caption,captured_on,uploaded_by)
        VALUES (${id},${input.kind},${type},${file.size},${file.buffer},${input.caption},${input.capturedOn ?? null},${ctx.actor}) RETURNING id`);
      await auditWorkspace(ctx,'file.uploaded','file',row.id);
      return row;
    },201));
  }
  async function fileContext(ctx: ActionContext, lock?:'share'|'update') {
    const id = uuid.parse(ctx.req.params.id);
    const file = await first<{ id: string; pet_id: string | null; visit_id: string | null; media_type: string; uploaded_by: string }>(ctx.tx,
      sql`SELECT id,pet_id,visit_id,media_type,uploaded_by FROM priyopet_workspace.private_files
        WHERE id=${id} AND removed_at IS NULL ${lock==='update'?sql`FOR UPDATE`:lock==='share'?sql`FOR SHARE`:sql``}`);
    await access(ctx,file);
    return file;
  }
  app.post(api + '/files/:id/grant', handle(photoRoles, async (ctx) => {
    const row = await fileContext(ctx);
    const grant = generateOpaqueToken();
    await ctx.tx.db.execute(sql`DELETE FROM priyopet_workspace.file_grants WHERE staff_id=${ctx.actor} AND expires_at <= now()`);
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.file_grants(digest,file_id,staff_id,expires_at)
      VALUES (${hashToken(grant)},${row.id},${ctx.actor},now() + interval '2 minutes')`);
    await auditWorkspace(ctx,'file.granted','file',row.id);
    return { token: grant, expiresIn: 120 };
  }));
  app.post(api + '/files/:id/download', handle(photoRoles, async (ctx) => {
    const file = await fileContext(ctx,'share');
    const { token, transport } = downloadInput.parse(ctx.req.body);
    await first(ctx.tx, sql`DELETE FROM priyopet_workspace.file_grants WHERE digest=${hashToken(token)}
      AND file_id=${file.id} AND staff_id=${ctx.actor} AND expires_at>now() RETURNING digest`, 'File grant is unavailable');
    let payload:Buffer;
    const extension = file.media_type === 'image/jpeg' ? 'jpg' : file.media_type === 'image/png' ? 'png' : 'pdf';
    const fileName='medical-'+file.id+'.'+extension;
    if(mirror){
      const objects=await ctx.tx.db.execute<{bytes:number;content_digest:string}>(sql`SELECT f.bytes,c.content_digest
        FROM priyopet_workspace.private_files f JOIN priyopet_workspace.private_object_copies c ON c.file_id=f.id AND c.store=${mirror.name}
        WHERE f.id=${file.id} AND f.removed_at IS NULL`);
      const object=objects.rows[0];
      try {
        if(object&&transport==='signed'&&mirror.signedDownload){
          const url=await mirror.signedDownload(file.id,file.media_type,fileName,{bytes:object.bytes,checksum:object.content_digest});
          await auditWorkspace(ctx,'file.signed_download_granted','file',file.id);
          return {url,fileName,expiresIn:45};
        }
        payload=object?await mirror.read(file.id,object.bytes,object.content_digest):
          (await first<{payload:Buffer}>(ctx.tx,sql`SELECT payload FROM priyopet_workspace.private_files
            WHERE id=${file.id} AND removed_at IS NULL`)).payload;
      } catch { throw new AppError(503,'Private attachment is temporarily unavailable',ERROR_CODES.INTERNAL_ERROR); }
    } else {
      payload=(await first<{payload:Buffer}>(ctx.tx,sql`SELECT payload FROM priyopet_workspace.private_files
        WHERE id=${file.id} AND removed_at IS NULL`)).payload;
    }
    ctx.res.set({ 'Content-Type':file.media_type, 'Content-Disposition':`attachment; filename="${fileName}"` });
    await auditWorkspace(ctx,'file.downloaded','file',file.id);
    return payload;
  }));
  app.delete(api + '/files/:id', handle(photoRoles, async (ctx) => {
    const file = await fileContext(ctx,'update');
    const signed=await ctx.tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.consent_attestations WHERE file_id=${file.id}`);
    if(signed.rows.length) throw BadRequest('Retained signed consent evidence cannot be withdrawn here');
    if (file.uploaded_by !== ctx.actor) throw BadRequest('Only the original uploader can withdraw this file');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.private_files SET removed_at=now() WHERE id=${file.id}`);
    await auditWorkspace(ctx,'file.withdrawn','file',file.id);
    return { id:file.id };
  }));
}

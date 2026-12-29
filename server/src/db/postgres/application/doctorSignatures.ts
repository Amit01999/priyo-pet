import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { auditWorkspace, clinicians, first, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';

const maxBytes = 512 * 1024;
const approved = () => process.env.PRIYOPET_SQL_DOCTOR_SIGNATURE_POLICY_APPROVED === '1';
export const signatureRevision = z.object({ previousId: uuid.nullable() }).strict();
export const signatureInput = signatureRevision.extend({
  confirmed: z.literal(true),
  png: z.string().max(Math.ceil(maxBytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export const issuePrescriptionInput = z.object({ confirmed: z.literal(true), signatureId: uuid.optional() }).strict();

async function currentSignature(ctx: ActionContext) {
  const { rows } = await ctx.tx.db.execute<{ id: string; created_at: Date; sha256: string }>(sql`
    SELECT id,created_at,sha256 FROM priyopet_workspace.doctor_signature_versions
    WHERE doctor_id=${ctx.actor} AND retired_at IS NULL`);
  return rows[0];
}

export async function attachableVersion(ctx: ActionContext, id: string) {
  if (!approved()) throw Forbidden('Doctor signature use is awaiting clinic approval');
  const { rows } = await ctx.tx.db.execute<{ png: Buffer; sha256: string }>(sql`
    SELECT png,sha256 FROM priyopet_workspace.doctor_signature_versions
    WHERE id=${id} AND doctor_id=${ctx.actor} AND retired_at IS NULL FOR SHARE`);
  const version = rows[0];
  if (!version) throw Conflict('Your signature changed. Reload and review before issuing.', 'WORKFLOW_CONFLICT');
  if (createHash('sha256').update(version.png).digest('hex')!==version.sha256) throw new Error('Invalid doctor signature bytes');
  return version.png;
}

export function mountDoctorSignatures(app: Express, api: string, handle: WorkspaceHandler) {
  const path = api + '/doctor-signature';
  const state = async (ctx: ActionContext) => {
    const enabled = approved();
    // Leave sensitive writes and reads off on the read-only candidate and before approval.
    if (!enabled) return { enabled, signature: null };
    const signature = await currentSignature(ctx);
    return { enabled, signature: signature ? { id: signature.id, createdAt: signature.created_at } : null };
  };
  app.get(path, handle(clinicians, state));
  app.patch(path, handle(clinicians, async ctx => {
    if (!approved()) throw Forbidden('Doctor signature use is awaiting clinic approval');
    const input = signatureInput.parse(ctx.req.body);
    const bytes = Buffer.from(input.png, 'base64');
    let png: Buffer;
    try {
      if (bytes.length > maxBytes || bytes.toString('base64') !== input.png) throw new Error();
      const image = sharp(bytes, {limitInputPixels: 2_000_000, failOn: 'warning'});
      const metadata = await image.metadata();
      if (metadata.format !== 'png' || (metadata.pages ?? 1)>1) throw new Error();
      png = await image.resize({width:600,height:200,fit:'inside',withoutEnlargement:true}).png().toBuffer();
      if(png.length>maxBytes) throw new Error();
    } catch {
      throw BadRequest('Select a static PNG signature up to 512 KiB');
    }
    await first(ctx.tx, sql`SELECT account_id FROM priyopet_workspace.doctor_profiles
      WHERE account_id=${ctx.actor} FOR UPDATE`, 'Register your doctor profile before adding a signature');
    const prior = await currentSignature(ctx);
    if ((prior?.id ?? null) !== input.previousId) throw Conflict('Your signature changed. Reload before replacing it.', 'WORKFLOW_CONFLICT');
    const digest = createHash('sha256').update(png).digest('hex');
    if (prior?.sha256 === digest) return state(ctx);
    if (prior) await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.doctor_signature_versions SET retired_at=now() WHERE id=${prior.id}`);
    const next = await first<{ id:string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.doctor_signature_versions(doctor_id,png,sha256)
      VALUES(${ctx.actor},${png},${digest}) RETURNING id`);
    await auditWorkspace(ctx,'doctor_signature.saved','doctor_signature',next.id,{before:{version:prior?.id??null},after:{version:next.id}});
    return state(ctx);
  }));
  app.delete(path, handle(clinicians, async ctx => {
    if (!approved()) throw Forbidden('Doctor signature use is awaiting clinic approval');
    const {previousId} = signatureRevision.parse(ctx.req.body);
    await first(ctx.tx, sql`SELECT account_id FROM priyopet_workspace.doctor_profiles WHERE account_id=${ctx.actor} FOR UPDATE`);
    const prior=await currentSignature(ctx);
    if(previousId===null || prior?.id!==previousId)throw Conflict('Your signature changed. Reload before withdrawing it.','WORKFLOW_CONFLICT');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.doctor_signature_versions SET retired_at=now() WHERE id=${previousId}`);
    await auditWorkspace(ctx,'doctor_signature.withdrawn','doctor_signature',previousId);
    return state(ctx);
  }));
}

import {sql} from 'drizzle-orm';
import {z} from 'zod';
import type {Express} from 'express';
import type {Scope} from '../commerce/repository.js';
import {Conflict,Forbidden} from '../../../errors/httpErrors.js';
import {auditWorkspace,first,type WorkspaceHandler} from './workspaceSupport.js';

export const medicalMediaTypes=z.enum(['image/jpeg','image/png','application/pdf']);
const documentKinds=z.enum(['laboratory','xray','medical_pdf','consent']);
export const attachmentSizeCeiling=16*1024*1024;
const documentClass=z.object({maxBytes:z.number().int().positive().max(attachmentSizeCeiling),
  types:z.array(medicalMediaTypes).min(1).max(3).refine(values=>new Set(values).size===values.length)}).strict();
const documentPolicies=z.partialRecord(documentKinds,documentClass);
export const saveDocumentSettings=z.object({revision:z.number().int().nonnegative(),policies:documentPolicies}).strict();

export async function readDocumentSettings(tx:Scope) {
  const {rows:[entry]}=await tx.db.execute<{value:unknown;revision:number}>(sql`SELECT value,revision FROM priyopet_workspace.workspace_settings
    WHERE key='medical_document_policy'`);
  const approved=process.env.PRIYOPET_SQL_MANAGED_DOCUMENT_POLICY_APPROVED==='1';
  const legacy=()=>documentPolicies.parse(JSON.parse(process.env.PRIYOPET_SQL_DOCUMENT_POLICY??'{}'));
  return {revision:entry?.revision??0,policies:entry&&approved?documentPolicies.parse(entry.value):legacy(),canManage:approved};
}

export function mountDocumentSettings(app:Express,api:string,handle:WorkspaceHandler) {
  const path=api+'/settings/medical-documents';
  const admins=['admin','superadmin'] as const;
  app.get(path,handle(admins,async({tx})=>readDocumentSettings(tx)));
  app.patch(path,handle(admins,async ctx=>{
    if(process.env.PRIYOPET_SQL_MANAGED_DOCUMENT_POLICY_APPROVED!=='1')throw Forbidden('Medical storage policy requires owner approval');
    const input=saveDocumentSettings.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,13)`);
    const current=await readDocumentSettings(ctx.tx);
    if(input.revision!==current.revision)throw Conflict('Medical storage policy changed. Reload before saving.','WORKFLOW_CONFLICT');
    const row=await first<{revision:number}>(ctx.tx,sql`INSERT INTO priyopet_workspace.workspace_settings(key,value,updated_by)
      VALUES('medical_document_policy',${JSON.stringify(input.policies)}::jsonb,${ctx.actor}) ON CONFLICT(key) DO UPDATE SET
      value=excluded.value,updated_by=excluded.updated_by,revision=workspace_settings.revision+1,updated_at=now() RETURNING revision`);
    await auditWorkspace(ctx,'medical_document_policy.updated','workspace',undefined,{before:{revision:current.revision},after:{revision:row.revision}});
    return {revision:row.revision,policies:input.policies,canManage:true};
  }));
}

import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { normalizeBdPhone, isValidBdPhone } from '../../../utils/phone.js';
import type { Scope } from '../commerce/repository.js';
import { readWorkspaceSettings } from './governance.js';
import { auditWorkspace, first, label, pagination, reception, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';

export const bdPhone = z.string().trim().refine(isValidBdPhone, 'Enter a valid Bangladesh mobile number')
  .transform(value => '+88' + normalizeBdPhone(value).slice(-11));
export const clientName=z.string().trim().min(2).max(160);
const caseInput=z.object({name:clientName,phone:bdPhone,targetId:uuid.optional(),evidenceReference:label,
  evidenceChecked:z.literal(true)}).strict();
const decisionInput=z.object({decision:z.enum(['approved','declined','revoked']),evidenceChecked:z.literal(true)}).strict();
const reviewQueue=pagination.omit({search:true}).extend({
  targetId:uuid.optional(), registration:z.literal('1').optional(),
}).strict().refine(input=>!input.targetId||!input.registration,'Choose one assignment target');
export const sharedPhoneInputs={caseInput,decisionInput,reviewQueue};

const adminRoles=['admin','superadmin'] as const;
const phoneOverrideApproved=()=>process.env.PRIYOPET_SQL_CANONICAL_CLIENT_PHONE_APPROVED==='1' &&
  process.env.PRIYOPET_SQL_SHARED_CLIENT_PHONE_APPROVED==='1';
const withheld=()=>Conflict('This mobile number needs an approved shared-number review', 'WORKFLOW_CONFLICT');
const stale=()=>Conflict('The shared-number review has changed. Request a new review.', 'WORKFLOW_CONFLICT');

type Review = {
  id:string; phone:string; applicant_name:string; target_id:string|null; target_revision:number|null;
  holder_ids:string[]; requested_by:string; decision:'approved'|'declined'|null;
  revoked_at:Date|null; applied_at:Date|null;
};

async function lockPhone(tx:Scope,phone:string) {
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30909,hashtext(${phone}))`);
}
async function group(tx:Scope,phone:string,excluding:string|null) {
  const {rows}=await tx.db.execute<{id:string}>(sql`SELECT id FROM priyopet_workspace.clients
    WHERE phone=${phone} AND archived_at IS NULL AND id IS DISTINCT FROM ${excluding}::uuid ORDER BY id`);
  return rows.map(row=>row.id);
}
async function unchangedGroup(tx:Scope,review:Review) {
  const ids=await group(tx,review.phone,review.target_id);
  if(ids.length!==review.holder_ids.length || ids.some((id,index)=>id!==review.holder_ids[index])) throw stale();
}
async function lockedReview(tx:Scope,id:string) {
  return first<Review>(tx,sql`SELECT id,phone,applicant_name,target_id,target_revision,holder_ids,requested_by,decision,revoked_at,applied_at
    FROM priyopet_workspace.shared_client_phone_reviews WHERE id=${id} FOR UPDATE`);
}

type Assignment={phone:string;name:string;existingId?:string;revision?:number;oldPhone?:string;phoneApprovalId?:string};
export async function assessPhone(ctx:ActionContext,input:Assignment) {
  const {tx}=ctx;
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,10)`);
  for(const phone of [...new Set([input.phone,input.oldPhone??input.phone])].sort())await lockPhone(tx,phone);
  const matches=await group(tx,input.phone,input.existingId??null);
  const duplicatePhone=matches.length>0;
  const changed=input.oldPhone!==input.phone;
  const policy=process.env.PRIYOPET_SQL_CANONICAL_CLIENT_PHONE_APPROVED==='1'?
    (await readWorkspaceSettings(tx)).settings.clientPhonePolicy:'warning';
  if(!input.phoneApprovalId){
    if(duplicatePhone&&changed&&policy==='block-new')throw withheld();
    return {duplicatePhone,reviewId:undefined};
  }
  if(!duplicatePhone||!changed||!phoneOverrideApproved())throw withheld();
  const review=await lockedReview(tx,input.phoneApprovalId);
  if(review.requested_by!==ctx.actor||review.decision!=='approved'||review.revoked_at||review.applied_at||
    review.phone!==input.phone||review.applicant_name!==input.name||
    review.target_id!==(input.existingId??null)||review.target_revision!==(input.revision??null))throw stale();
  await unchangedGroup(tx,review);
  return {duplicatePhone,reviewId:review.id};
}

export async function recordPhoneApproval(ctx:ActionContext,reviewId:string|undefined,clientId:string) {
  if(!reviewId)return;
  await first(ctx.tx,sql`UPDATE priyopet_workspace.shared_client_phone_reviews
    SET applied_client_id=${clientId},applied_at=now() WHERE id=${reviewId}
    AND decision='approved' AND revoked_at IS NULL AND applied_at IS NULL RETURNING id`);
  await auditWorkspace(ctx,'shared_phone.applied','shared_phone',reviewId,{after:{clientId}});
}

export function mountSharedClientPhone(app:Express,api:string,handle:WorkspaceHandler) {
  const path=api+'/shared-phone-reviews';
  app.get(path,handle([...reception,...adminRoles],async ctx=>{
    const query=reviewQueue.parse(ctx.req.query);
    const {rows}=await ctx.tx.db.execute(sql`SELECT id,phone,applicant_name,target_id,
      CASE WHEN applied_at IS NOT NULL THEN 'applied' WHEN revoked_at IS NOT NULL THEN 'revoked'
        ELSE coalesce(decision,'pending') END AS status,requested_at,
      cardinality(holder_ids) AS holder_count
      ${ctx.role==='receptionist'?sql``:sql`,evidence_reference`}
      FROM priyopet_workspace.shared_client_phone_reviews
      WHERE true ${ctx.role==='receptionist'?sql`AND requested_by=${ctx.actor}`:sql``}
      ${query.targetId?sql`AND target_id=${query.targetId}`:sql``}
      ${query.registration?sql`AND target_id IS NULL`:sql``}
      ORDER BY requested_at DESC,id LIMIT ${query.limit+1} OFFSET ${(query.page-1)*query.limit}`);
    return {canApprove:phoneOverrideApproved(),hasMore:rows.length>query.limit,items:rows.slice(0,query.limit)};
  }));
  app.post(path,handle(reception,async ctx=>{
    const {tx,actor}=ctx;
    const data=caseInput.parse(ctx.req.body);
    const target=data.targetId?await first<{revision:number;phone:string}>(tx,sql`SELECT revision,phone FROM priyopet_workspace.clients
      WHERE id=${data.targetId} AND archived_at IS NULL FOR SHARE`):undefined;
    await lockPhone(tx,data.phone);
    const holders=await group(tx,data.phone,data.targetId??null);
    if(!holders.length||target?.phone===data.phone)throw Conflict('This number has no new shared assignment to review','WORKFLOW_CONFLICT');
    const {rows}=await tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.shared_client_phone_reviews
      (phone,applicant_name,target_id,target_revision,holder_ids,evidence_reference,requested_by)
      VALUES (${data.phone},${data.name},${data.targetId??null},${target?.revision??null},
      ARRAY[${sql.join(holders.map(id=>sql`${id}::uuid`),sql`,`)}],${data.evidenceReference},${actor})
      ON CONFLICT DO NOTHING RETURNING id`);
    const id=rows[0]?.id;
    if(!id)throw Conflict('A shared-number review already exists for this assignment','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'shared_phone.requested','shared_phone',id,{after:{targetId:data.targetId??null,holderCount:holders.length}});
    return {id,status:'pending'};
  },201));
  app.post(path+'/:id/decision',handle(adminRoles,async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const {decision}=decisionInput.parse(ctx.req.body);
    const review=await lockedReview(ctx.tx,id);
    if(review.requested_by===ctx.actor||review.applied_at||review.revoked_at ||
      (decision==='revoked'?review.decision!=='approved':review.decision!==null))throw stale();
    if(decision==='approved'){
      if(!phoneOverrideApproved())throw Forbidden('Shared-number approvals are awaiting the clinic identity policy');
      await unchangedGroup(ctx.tx,review);
    }
    if(decision==='revoked')await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.shared_client_phone_reviews
      SET revoked_by=${ctx.actor},revoked_at=now() WHERE id=${id}`);
    else await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.shared_client_phone_reviews
      SET decision=${decision},decided_by=${ctx.actor},decided_at=now() WHERE id=${id}`);
    await auditWorkspace(ctx,'shared_phone.decided','shared_phone',id,{after:{decision}});
    return {id,status:decision};
  }));
}

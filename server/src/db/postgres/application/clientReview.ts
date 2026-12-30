import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { auditWorkspace, first, label, pagination, reception, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const administrators=['admin','superadmin'] as const;
const canMerge=()=>process.env.PRIYOPET_SQL_CLIENT_MERGE_APPROVED==='1';
const canMinimize=()=>process.env.PRIYOPET_SQL_CONTACT_MINIMIZATION_APPROVED==='1';
type Person={id:string;revision:number;linked_customer:string|null;phone:string;whatsapp_phone:string|null;email:string|null};
const requestSchema=z.object({targetId:uuid,reason:label,evidenceChecked:z.literal(true)}).strict();
const decisionSchema=z.object({decision:z.enum(['approved','declined']),evidenceChecked:z.literal(true)}).strict();

async function erasureConstraints(tx:Scope,clientId:string){
  return first<{linked_account:boolean;pet_history:boolean;billing_history:boolean;identity_review:boolean;delivery_review:boolean}>(tx,sql`
    SELECT linked_customer IS NOT NULL AS linked_account,
      EXISTS(SELECT FROM priyopet_workspace.pets WHERE client_id=c.id) AS pet_history,
      EXISTS(SELECT FROM priyopet_workspace.invoices WHERE client_id=c.id) AS billing_history,
      (EXISTS(SELECT FROM priyopet_workspace.clients WHERE merged_into=c.id) OR
       EXISTS(SELECT FROM priyopet_workspace.client_link_reviews WHERE client_id=c.id AND status='pending')) AS identity_review,
      EXISTS(SELECT FROM priyopet_workspace.message_jobs WHERE client_id=c.id AND status IN ('working','submitted','uncertain')) AS delivery_review
    FROM priyopet_workspace.clients c WHERE c.id=${clientId} AND c.archived_at IS NULL`);
}

export function mountClientReview(app:Express,api:string,handle:WorkspaceHandler) {
  app.get(api+'/client-merges',handle(administrators,async({tx,req})=>{
    const p=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT m.id,s.name AS source,t.name AS target,m.reason,m.proposed_at,m.decision,m.decided_at
      FROM priyopet_workspace.client_merge_reviews m JOIN priyopet_workspace.clients s ON s.id=m.source_id
      JOIN priyopet_workspace.clients t ON t.id=m.target_id ORDER BY m.proposed_at DESC,m.id
      LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`)).rows;
  }));
  app.post(api+'/clients/:id/merge-review',handle(reception,async(ctx)=>{
    const sourceId=uuid.parse(ctx.req.params.id);
    const data=requestSchema.parse(ctx.req.body);
    if(sourceId===data.targetId) throw BadRequest('Select two different clients');
    const rows=await ctx.tx.db.execute<Person>(sql`SELECT id,revision,linked_customer,phone,whatsapp_phone,email FROM priyopet_workspace.clients
      WHERE id IN (${sourceId},${data.targetId}) AND archived_at IS NULL ORDER BY id FOR SHARE`);
    const source=rows.rows.find(row=>row.id===sourceId);
    const target=rows.rows.find(row=>row.id===data.targetId);
    if(!source||!target) throw BadRequest('Both clients must be active');
    const review=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.client_merge_reviews
      (source_id,target_id,source_revision,target_revision,reason,proposed_by)
      VALUES (${source.id},${target.id},${source.revision},${target.revision},${data.reason},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'client_merge.proposed','client_merge',review.id);
    return review;
  },201));
  app.post(api+'/client-merges/:id/decision',handle(administrators,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=decisionSchema.parse(ctx.req.body);
    const {tx,actor}=ctx;
    const review=await first<{source_id:string;target_id:string;source_revision:number;target_revision:number;proposed_by:string;decision:string|null}>(
      tx,sql`SELECT source_id,target_id,source_revision,target_revision,proposed_by,decision FROM priyopet_workspace.client_merge_reviews
      WHERE id=${id} FOR UPDATE`);
    if(review.decision||review.proposed_by===actor) throw Conflict('An independent reviewer must decide an open review','WORKFLOW_CONFLICT');
    if(data.decision==='approved'){
      if(!canMerge()) throw Forbidden('Client merge approval requires the clinic identity policy');
      const result=await tx.db.execute<Person>(sql`SELECT id,revision,linked_customer,phone,whatsapp_phone,email FROM priyopet_workspace.clients
        WHERE id IN (${review.source_id},${review.target_id}) AND archived_at IS NULL ORDER BY id FOR UPDATE`);
      const source=result.rows.find(row=>row.id===review.source_id);
      const target=result.rows.find(row=>row.id===review.target_id);
      if(!source||!target||source.revision!==review.source_revision||target.revision!==review.target_revision)
        throw Conflict('The client records changed after review was requested','WORKFLOW_CONFLICT');
      if(source.linked_customer) throw Conflict('The source account link requires a separate identity review','WORKFLOW_CONFLICT');
      const pending=await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.client_link_reviews
        WHERE client_id IN (${source.id},${target.id}) AND status='pending' LIMIT 1`);
      if(pending.rows.length) throw Conflict('Resolve the existing account link review first','WORKFLOW_CONFLICT');
      const privacy=await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.data_requests
        WHERE client_id IN (${source.id},${target.id}) AND status IN ('review','approved') LIMIT 1`);
      if(privacy.rows.length) throw Conflict('Resolve pending privacy requests before merging','WORKFLOW_CONFLICT');
      // Financial snapshots and historic consent retain their original client references.
      await tx.db.execute(sql`UPDATE priyopet_workspace.pets SET client_id=${target.id},updated_at=now(),revision=revision+1 WHERE client_id=${source.id}`);
      await tx.db.execute(sql`UPDATE priyopet_workspace.clients SET merged_into=${target.id},revision=revision+1,updated_at=now()
        WHERE merged_into=${source.id}`);
      await tx.db.execute(sql`UPDATE priyopet_workspace.clients SET merged_into=${target.id},archived_at=now(),revision=revision+1,updated_at=now()
        WHERE id=${source.id}`);
      await tx.db.execute(sql`UPDATE priyopet_workspace.clients SET revision=revision+1,updated_at=now() WHERE id=${target.id}`);
      // Archive the source destination and carry only explicit denials for an identical destination.
      await tx.db.execute(sql`INSERT INTO priyopet_workspace.consent_events(client_id,channel,purpose,allowed,staff_id)
        SELECT ${target.id}, a.channel,a.purpose,false,${actor} FROM
          (SELECT DISTINCT ON(channel,purpose) channel,purpose,allowed FROM priyopet_workspace.consent_events
           WHERE client_id=${source.id} ORDER BY channel,purpose,id DESC) a
        WHERE NOT a.allowed AND ((a.channel='sms' AND ${source.phone===target.phone}) OR
          (a.channel='whatsapp' AND ${(source.whatsapp_phone??source.phone)===(target.whatsapp_phone??target.phone)}) OR
          (a.channel='email' AND ${!!source.email&&source.email.toLowerCase()===target.email?.toLowerCase()}))`);
      await tx.db.execute(sql`WITH blocked AS (
        UPDATE priyopet_workspace.message_jobs SET status='blocked' WHERE client_id=${source.id} AND status='queued' RETURNING id)
        INSERT INTO priyopet_workspace.message_attempts(job_id,outcome) SELECT id,'blocked' FROM blocked`);
    }
    await tx.db.execute(sql`UPDATE priyopet_workspace.client_merge_reviews SET decision=${data.decision},decided_by=${actor},decided_at=now()
      WHERE id=${id}`);
    await auditWorkspace(ctx,'client_merge.decided','client_merge',id,{after:{decision:data.decision,source:review.source_id,target:review.target_id}});
    return {id,decision:data.decision};
  }));
  app.get(api+'/data-requests/:id/disposition',handle(administrators,async({tx,actor,req})=>{
    const id=uuid.parse(req.params.id);
    const request=await first<{client_id:string;status:string;reviewed_by:string|null;requested_by:string|null}>(tx,sql`
      SELECT client_id,status,reviewed_by,requested_by FROM priyopet_workspace.data_requests WHERE id=${id} AND kind='erasure'`);
    const constraints=request.status==='review'||request.status==='approved'?await erasureConstraints(tx,request.client_id):null;
    await auditWorkspace({tx,actor},'data_request.disposition_viewed','data_request',id);
    return {constraints,policyApproved:canMinimize(),ready:canMinimize()&&request.status==='approved'&&
      actor!==request.requested_by&&actor!==request.reviewed_by&&constraints!==null&&Object.values(constraints).every(value=>!value)};
  }));
  app.post(api+'/data-requests/:id/minimize',handle(administrators,async(ctx)=>{
    if(!canMinimize()) throw Forbidden('Contact minimization requires the approved retention policy');
    const id=uuid.parse(ctx.req.params.id);
    z.object({confirmed:z.literal(true)}).strict().parse(ctx.req.body);
    const {tx,actor}=ctx;
    const request=await first<{client_id:string;reviewed_by:string|null;requested_by:string|null}>(tx,sql`
      SELECT client_id,reviewed_by,requested_by FROM priyopet_workspace.data_requests
      WHERE id=${id} AND kind='erasure' AND status='approved' FOR UPDATE`);
    if(actor===request.reviewed_by||actor===request.requested_by) throw Forbidden('An independent operator must apply contact minimization');
    await first(tx,sql`SELECT id FROM priyopet_workspace.clients
      WHERE id=${request.client_id} AND archived_at IS NULL FOR UPDATE`);
    const constraints=await erasureConstraints(tx,request.client_id);
    if(constraints.linked_account) throw Conflict('The linked account requires a separate privacy review','WORKFLOW_CONFLICT');
    if(Object.values(constraints).some(Boolean)) throw Conflict('This record has protected retention dependencies','WORKFLOW_CONFLICT');
    // The archived row retains the reference and a valid synthetic sentinel, never a routable active contact.
    await tx.db.execute(sql`UPDATE priyopet_workspace.clients SET name='Archived client',phone='+8801700000000',email=NULL,
      whatsapp_phone=NULL,notes='',address='',archived_at=now(),revision=revision+1,updated_at=now() WHERE id=${request.client_id}`);
    await tx.db.execute(sql`WITH blocked AS (
      UPDATE priyopet_workspace.message_jobs SET status='blocked' WHERE client_id=${request.client_id} AND status='queued' RETURNING id)
      INSERT INTO priyopet_workspace.message_attempts(job_id,outcome) SELECT id,'blocked' FROM blocked`);
    await tx.db.execute(sql`UPDATE priyopet_workspace.data_requests SET status='processed' WHERE id=${id}`);
    await auditWorkspace(ctx,'data_request.contact_minimized','data_request',id);
    return {id,status:'processed'};
  }));
}

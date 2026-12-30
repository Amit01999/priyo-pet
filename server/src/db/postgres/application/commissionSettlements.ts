import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { escapeLike, poisha, type Scope } from '../commerce/repository.js';
import { auditWorkspace, first, label, operational, pagination, readWorkspaceRecord, saveWorkspaceRecord, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const kind=z.enum(['correction','payout']);
const decimal=z.string().regex(/^-?(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/);
const requestInput=z.object({entryId:uuid,requestKey:uuid,kind,amount:decimal,evidenceReference:label,rationale:label}).strict()
  .refine(input=>input.kind!=='payout'||!input.amount.startsWith('-'),'Payout must be positive');
const decisionInput=z.object({decision:z.enum(['posted','declined']),evidenceChecked:z.literal(true)}).strict();
const policy=z.object({allowCorrections:z.boolean(),allowPayouts:z.boolean()}).strict();
const policyInput=z.object({revision:z.number().int().nonnegative(),value:policy}).strict();
const listing=pagination.extend({entryId:uuid.optional()}).strict();
const requestListing=listing.omit({search:true}).strict();
export const commissionSettlementInputs={requestInput,decisionInput,policyInput,listing,requestListing};

const defaults={allowCorrections:false,allowPayouts:false};
const key='commission_settlement_policy';
const ownerApproved=()=>process.env.PRIYOPET_SQL_COMMISSION_SETTLEMENT_APPROVED==='1';
const readPolicy=(tx:Scope)=>readWorkspaceRecord(tx,key,policy,defaults);
type EntryRow={id:string;amount_minor:string;correction_minor:string;paid_minor:string};
type Proposal={id:string;entry_id:string;kind:z.infer<typeof kind>;amount_minor:string;evidence_reference:string;
  rationale:string;requested_by:string};
export const commissionAmountProjection=sql`
  SELECT coalesce(sum(r.amount_minor) FILTER (WHERE r.kind='correction'),0) AS correction,
    coalesce(sum(r.amount_minor) FILTER (WHERE r.kind='payout'),0) AS paid
  FROM priyopet_workspace.commission_settlement_requests r
    JOIN priyopet_workspace.commission_settlement_decisions d ON d.request_id=r.id AND d.decision='posted'`;

async function allowed(tx:Scope,intent:z.infer<typeof kind>) {
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,65)`);
  const {value}=await readPolicy(tx);
  if(!ownerApproved()||!(intent==='correction'?value.allowCorrections:value.allowPayouts))
    throw Forbidden('This commission operation requires an approved active policy');
}

export function mountCommissionSettlements(app:Express,api:string,handle:WorkspaceHandler) {
  const settings=api+'/settings/commission-settlement';
  const entries=api+'/commission-settlements/entries';
  const requests=api+'/commission-settlements/requests';
  app.get(settings,handle(['admin','superadmin'],async({tx})=>({...await readPolicy(tx),ownerApproved:ownerApproved()})));
  app.patch(settings,handle(['superadmin'],async ctx=>{
    const input=policyInput.parse(ctx.req.body);
    if(!ownerApproved()&&(input.value.allowCorrections||input.value.allowPayouts))
      throw Forbidden('Commission settlement must be authorized by the clinic before activation');
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,65)`);
    const before=await readPolicy(ctx.tx);
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,input.value);
    await auditWorkspace(ctx,'commission.policy_saved','commission_policy',undefined,
      {before:{...before.value,revision:before.revision},after:{...saved.value,revision:saved.revision}});
    return {...saved,ownerApproved:ownerApproved()};
  }));
  app.get(entries,handle(operational,async({tx,req})=>{
    const q=listing.parse(req.query);
    const {rows}=await tx.db.execute(sql`SELECT e.id,a.name AS doctor,i.number AS invoice_number,r.service_code,
      e.amount_minor::text,ledger.correction::text AS correction_minor,ledger.paid::text AS paid_minor,
      (e.amount_minor+ledger.correction-ledger.paid)::text AS payable_minor,e.posted_at
      FROM priyopet_workspace.commission_entries e JOIN priyopet_workspace.commission_rates r ON r.id=e.rate_id
      JOIN priyopet_identity.accounts a ON a.id=r.doctor_id
      JOIN priyopet_workspace.invoice_lines l ON l.id=e.line_id JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
      CROSS JOIN LATERAL (${commissionAmountProjection} WHERE r.entry_id=e.id) ledger
      WHERE true ${q.entryId?sql`AND e.id=${q.entryId}`:sql``}
      ${q.search?sql`AND (a.name ILIKE ${escapeLike(q.search)} OR i.number ILIKE ${escapeLike(q.search)})`:sql``}
      ORDER BY e.posted_at DESC,e.id LIMIT ${q.limit+1} OFFSET ${(q.page-1)*q.limit}`);
    const snapshot=await readPolicy(tx);
    return {items:rows.slice(0,q.limit),hasMore:rows.length>q.limit,
      allowCorrections:ownerApproved()&&snapshot.value.allowCorrections,allowPayouts:ownerApproved()&&snapshot.value.allowPayouts};
  }));
  app.get(requests,handle(operational,async({tx,req,actor,role})=>{
    const q=requestListing.parse(req.query);
    const {rows}=await tx.db.execute(sql`SELECT p.id,p.entry_id,p.kind,p.amount_minor::text,p.evidence_reference,p.rationale,p.requested_at,
      d.decided_at,coalesce(d.decision,'pending') AS status,
      (${role==='superadmin'} AND p.requested_by<>${actor} AND d.request_id IS NULL) AS can_review
      FROM priyopet_workspace.commission_settlement_requests p
      LEFT JOIN priyopet_workspace.commission_settlement_decisions d ON d.request_id=p.id
      ${q.entryId?sql`WHERE p.entry_id=${q.entryId}`:sql``}
      ORDER BY p.requested_at DESC,p.id LIMIT ${q.limit+1} OFFSET ${(q.page-1)*q.limit}`);
    return {items:rows.slice(0,q.limit),hasMore:rows.length>q.limit};
  }));
  app.post(requests,handle(operational,async ctx=>{
    const payload=requestInput.parse(ctx.req.body);
    const {tx,actor}=ctx;
    await allowed(tx,payload.kind);
    const magnitude=poisha(payload.amount.replace(/^-/,''));
    const amount=(payload.amount.startsWith('-')?-magnitude:magnitude).toString();
    if(amount==='0') throw Conflict('Record a nonzero amount','WORKFLOW_CONFLICT');
    await first(tx,sql`SELECT id FROM priyopet_workspace.commission_entries WHERE id=${payload.entryId}`);
    const inserted=await tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.commission_settlement_requests
      (entry_id,kind,amount_minor,evidence_reference,rationale,request_key,requested_by)
      VALUES(${payload.entryId},${payload.kind},${amount},${payload.evidenceReference},${payload.rationale},${payload.requestKey},${actor})
      ON CONFLICT(requested_by,request_key) DO NOTHING RETURNING id`);
    const id=inserted.rows[0]?.id;
    if(id){
      await auditWorkspace(ctx,'commission.settlement_requested','commission_settlement',id,
        {after:{entryId:payload.entryId,kind:payload.kind,amountMinor:amount}});
      return {id};
    }
    const prior=await first<Proposal>(tx,sql`SELECT id,entry_id,kind,amount_minor::text,evidence_reference,rationale,requested_by
      FROM priyopet_workspace.commission_settlement_requests WHERE requested_by=${actor} AND request_key=${payload.requestKey}`);
    if(prior.entry_id!==payload.entryId||prior.kind!==payload.kind||prior.amount_minor!==amount||
      prior.evidence_reference!==payload.evidenceReference||prior.rationale!==payload.rationale)
      throw Conflict('This request key belongs to a different commission entry','WORKFLOW_CONFLICT');
    return {id:prior.id};
  },201));
  app.post(requests+'/:id/decision',handle(['superadmin'],async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=decisionInput.parse(ctx.req.body);
    const {tx,actor}=ctx;
    const proposal=await first<Proposal>(tx,sql`SELECT id,entry_id,kind,amount_minor::text,evidence_reference,rationale,requested_by
      FROM priyopet_workspace.commission_settlement_requests WHERE id=${id}`);
    if(proposal.requested_by===actor)throw Forbidden('A separate reviewer must decide this request');
    if(data.decision==='posted')await allowed(tx,proposal.kind);
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30924,hashtext('commission-entry:'||${proposal.entry_id}))`);
    const {rows:[prior]}=await tx.db.execute<{decision:string;decided_by:string}>(sql`SELECT decision,decided_by
      FROM priyopet_workspace.commission_settlement_decisions WHERE request_id=${id}`);
    if(prior){
      if(prior.decision!==data.decision||prior.decided_by!==actor)throw Conflict('This commission request has been decided','WORKFLOW_CONFLICT');
      return {id,status:prior.decision};
    }
    if(data.decision==='posted'){
      const entry=await first<EntryRow>(tx,sql`SELECT e.id,e.amount_minor::text,ledger.correction::text AS correction_minor,
        ledger.paid::text AS paid_minor FROM priyopet_workspace.commission_entries e
        CROSS JOIN LATERAL (${commissionAmountProjection} WHERE r.entry_id=e.id) ledger WHERE e.id=${proposal.entry_id}`);
      const amount=BigInt(proposal.amount_minor);
      const corrected=BigInt(entry.amount_minor)+BigInt(entry.correction_minor)+(proposal.kind==='correction'?amount:0n);
      if(corrected<BigInt(entry.paid_minor)+(proposal.kind==='payout'?amount:0n))
        throw Conflict('This operation exceeds the unpaid commission balance','WORKFLOW_CONFLICT');
    }
    const reference=proposal.kind==='payout'&&data.decision==='posted'?proposal.evidence_reference.toLowerCase():null;
    const inserted=await tx.db.execute(sql`INSERT INTO priyopet_workspace.commission_settlement_decisions
      (request_id,decision,decided_by,payout_reference) VALUES(${id},${data.decision},${actor},${reference})
      ON CONFLICT DO NOTHING RETURNING request_id`);
    if(!inserted.rows.length)throw Conflict('This payout reference has already been recorded','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'commission.settlement_decided','commission_settlement',id,
      {after:{status:data.decision,kind:proposal.kind,amountMinor:proposal.amount_minor}});
    return {id,status:data.decision};
  }));
}

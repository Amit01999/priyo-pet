import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden, Unauthorized } from '../../../errors/httpErrors.js';
import { type CommerceRepository, type CommerceSession, type Scope, publicId } from '../commerce/repository.js';
import { money } from './inventory.js';
import { auditWorkspace, first, label, uuid } from './workspaceSupport.js';

type Actor = CommerceSession & {generation:number};
type OrderRef = {id:string;status:string;verified:boolean};
const enabled=()=>process.env.PRIYOPET_SQL_WEB_RETURNS_APPROVED==='1';
const financial=()=>process.env.PRIYOPET_SQL_FINANCE_POSTING_APPROVED==='1'&&process.env.PRIYOPET_SQL_REFUND_POLICY_APPROVED==='1';
const disposition=()=>process.env.PRIYOPET_SQL_RETURN_DISPOSITION_APPROVED==='1';
const blocked=(message:string)=>Conflict(message,'WORKFLOW_CONFLICT');
export const webReturnInput=z.object({
  key:uuid,lineId:uuid,units:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),reason:label,
  kind:z.enum(['physical_return','paid_cancellation']).default('physical_return'),
}).strict();
export const webReturnReview=z.discriminatedUnion('action',[
  z.object({action:z.literal('intake'),outcome:z.enum(['received','declined']),note:label}).strict(),
  z.object({action:z.literal('disposition'),outcome:z.enum(['quarantine','supplier_return','discard']),note:label}).strict(),
  z.object({action:z.literal('authorize'),outcome:z.enum(['refund','credit_adjustment','declined']),amount:money,note:label}).strict(),
  z.object({action:z.literal('post'),proof:z.string().trim().min(3).max(160)}).strict(),
]);

async function lockActor(tx:Scope,actor:Actor) {
  const active=await tx.db.execute(sql`SELECT id FROM priyopet_identity.accounts
    WHERE id=${actor.accountId} AND realm=${actor.realm} AND generation=${actor.generation} AND active AND archived_at IS NULL
    ${actor.realm==='staff'?sql`AND staff_role IN ('admin','superadmin')`:sql``} FOR SHARE`);
  if(!active.rows.length)throw Unauthorized();
  if(actor.realm==='staff') {
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,11)`);
    const restrictions=await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.role_restrictions r
      JOIN priyopet_identity.accounts a ON r.role=a.staff_role WHERE a.id=${actor.accountId} AND r.area='billing'`);
    if(restrictions.rows.length)throw Forbidden('Billing is restricted for your role');
  }
}

async function loadOrder(tx:Scope,actor:Actor,id:string,lock=false) {
  return first<OrderRef>(tx,sql`SELECT o.id,o.status,EXISTS(SELECT 1 FROM priyopet_sales.shop_payment_decisions d
    WHERE d.order_id=o.id AND d.outcome='Verified') AS verified FROM priyopet_sales.orders o WHERE o.public_id=${publicId(id)}
    ${actor.realm==='customer'?sql`AND o.owner_id=${actor.accountId}`:sql``} ${lock?sql`FOR UPDATE OF o`:sql``}`);
}

async function payment(tx:Scope,order:string) {
  return first<{amount:string|null;reference:string}>(tx,sql`SELECT c.amount_minor::text AS amount,c.normalized_reference AS reference
    FROM priyopet_sales.shop_payment_claims c JOIN priyopet_sales.shop_payment_decisions d ON d.order_id=c.order_id
    WHERE c.order_id=${order} AND d.outcome='Verified'`, 'The order has no verified payment evidence');
}

export function webReturns(repository:CommerceRepository) {
  return {
    read(actor:Actor,publicOrder:string) {
      return repository.transact(async tx=>{
        await lockActor(tx,actor);
        const order=await loadOrder(tx,actor,publicOrder);
        const staff=actor.realm==='staff';
        const {rows:lines}=await tx.db.execute(sql`SELECT l.id,l.name,l.variant_label,l.quantity::text,
          (l.quantity-coalesce((SELECT sum(r.units) FROM priyopet_workspace.web_return_requests r
            LEFT JOIN priyopet_workspace.web_return_intakes i ON i.request_id=r.id WHERE r.line_id=l.id
             AND (i.outcome IS NULL OR i.outcome<>'declined')),0))::text AS available_units
          FROM priyopet_sales.order_lines l WHERE l.order_id=${order.id} ORDER BY l.position`);
        const {rows:requests}=await tx.db.execute(sql`SELECT r.id,r.line_id,r.kind,r.units::text,
          ${staff?sql`r.reason`:sql`CASE WHEN r.requested_by=${actor.accountId} THEN r.reason END`} AS reason,r.created_at,
          i.outcome AS intake,d.disposition,f.outcome AS financial_decision,f.amount_minor::text,p.posted_at
          FROM priyopet_workspace.web_return_requests r
          LEFT JOIN priyopet_workspace.web_return_intakes i ON i.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_dispositions d ON d.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_decisions f ON f.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_postings p ON p.request_id=r.id
          WHERE r.order_id=${order.id} ORDER BY r.created_at DESC,r.id LIMIT 100`);
        return {orderStatus:order.status,canRequest:enabled()&&(order.status==='Delivered'||staff&&order.status==='Cancelled'&&order.verified),
          canReview:staff&&enabled(),canDispose:staff&&enabled()&&disposition(),canAuthorize:staff&&enabled()&&financial(),lines,requests};
      });
    },
    request(actor:Actor,publicOrder:string,body:unknown) {
      if(!enabled()) throw Forbidden('Online return intake requires an approved policy');
      const data=webReturnInput.parse(body);
      return repository.transact(async tx=>{
        await lockActor(tx,actor);
        const order=await loadOrder(tx,actor,publicOrder,true);
        const existing=await tx.db.execute<{id:string;order_id:string;line_id:string;units:string;kind:string;reason:string}>(sql`
          SELECT id,order_id,line_id,units::text,kind,reason FROM priyopet_workspace.web_return_requests
          WHERE requested_by=${actor.accountId} AND request_key=${data.key}`);
        if(existing.rows[0]){
          const r=existing.rows[0];
          if(r.order_id!==order.id||r.line_id!==data.lineId||r.units!==String(data.units)||r.kind!==data.kind||r.reason!==data.reason)
            throw blocked('The request key already belongs to a different return');
          return {id:r.id};
        }
        if(data.kind==='physical_return'&&order.status!=='Delivered') throw blocked('Wait for delivery before requesting a physical return');
        if(data.kind==='paid_cancellation') {
          if(actor.realm!=='staff'||order.status!=='Cancelled')throw Forbidden('Payment review requires an eligible cancelled order');
          await payment(tx,order.id);
        }
        const item=await first<{quantity:string;requested:string}>(tx,sql`SELECT l.quantity::text,
          coalesce((SELECT sum(r.units) FROM priyopet_workspace.web_return_requests r LEFT JOIN priyopet_workspace.web_return_intakes i ON i.request_id=r.id
            WHERE r.line_id=l.id AND (i.outcome IS NULL OR i.outcome<>'declined')),0)::text AS requested
          FROM priyopet_sales.order_lines l WHERE l.id=${data.lineId} AND l.order_id=${order.id}`);
        if(BigInt(item.requested)+BigInt(data.units)>BigInt(item.quantity))throw blocked('The return exceeds the available order-line quantity');
        const row=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.web_return_requests
          (order_id,line_id,request_key,requested_by,kind,units,reason)
          VALUES(${order.id},${data.lineId},${data.key},${actor.accountId},${data.kind},${data.units},${data.reason}) RETURNING id`);
        await auditWorkspace({tx,actor:actor.accountId},'web_return.requested','web_return',row.id,{after:{kind:data.kind,units:data.units}});
        return row;
      });
    },
    review(actor:Actor,publicOrder:string,returnId:string,body:unknown) {
      if(actor.realm!=='staff'||!enabled())throw Forbidden('Online returns require an approved management policy');
      const id=uuid.parse(returnId);
      const data=webReturnReview.parse(body);
      return repository.transact(async tx=>{
        await lockActor(tx,actor);
        const order=await loadOrder(tx,actor,publicOrder,true);
        const person=actor.accountId;
        const r=await first<{id:string;kind:string;units:string;line_id:string;requested_by:string;intake:string|null;intake_actor:string|null;
          disposition:string|null;financial_outcome:string|null;amount_minor:string|null;authorizer:string|null;posted_at:Date|null}>(tx,sql`
          SELECT r.id,r.kind,r.units::text,r.line_id,r.requested_by,i.outcome AS intake,i.actor AS intake_actor,d.disposition,
            f.outcome AS financial_outcome,f.amount_minor::text,f.actor AS authorizer,p.posted_at
          FROM priyopet_workspace.web_return_requests r LEFT JOIN priyopet_workspace.web_return_intakes i ON i.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_dispositions d ON d.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_decisions f ON f.request_id=r.id
          LEFT JOIN priyopet_workspace.web_return_postings p ON p.request_id=r.id WHERE r.id=${id} AND r.order_id=${order.id}`);
        if(data.action==='intake') {
          if(r.intake)throw blocked('Intake was already recorded');
          if(r.kind!=='physical_return'&&data.outcome==='received')throw blocked('Cancelled-order financial review does not accept physical stock');
          if(r.financial_outcome)throw blocked('Financial review has already closed intake');
          await tx.db.execute(sql`INSERT INTO priyopet_workspace.web_return_intakes(request_id,outcome,actor,note)
            VALUES(${id},${data.outcome},${person},${data.note})`);
        } else if(data.action==='disposition') {
          if(!disposition())throw Forbidden('Stock disposition requires approved policy');
          if(r.intake!=='received'||r.disposition)throw blocked('Record physical receipt before disposing of the goods');
          if(r.intake_actor===person)throw Forbidden('A separate inventory reviewer must record disposition');
          await tx.db.execute(sql`INSERT INTO priyopet_workspace.web_return_dispositions(request_id,disposition,actor,note)
            VALUES(${id},${data.outcome},${person},${data.note})`);
        } else if(data.action==='authorize') {
          if(!financial())throw Forbidden('Financial review requires approved finance and refund policies');
          if(r.financial_outcome||r.intake==='declined')throw blocked('This request already has a decision or was declined at intake');
          if(person===r.requested_by||person===r.intake_actor)throw Forbidden('Use a separate financial reviewer');
          if((data.amount===0n)!==(data.outcome==='declined'))throw BadRequest('Enter zero for a decline and a positive amount for approval');
          if(data.outcome!=='declined') {
            if(r.kind==='physical_return'&&r.intake!=='received')throw blocked('Record physical receipt before authorizing the adjustment');
            const verified=await payment(tx,order.id);
            if(verified.amount===null)throw blocked('Verified amount is unknown. Review the historical evidence separately.');
            const cap=await first<{line_total:string;unit_price:string;line_authorized:string;order_authorized:string}>(tx,sql`
              SELECT l.total_minor::text AS line_total,l.selling_minor::text AS unit_price,
                coalesce(sum(f.amount_minor) FILTER(WHERE x.line_id=l.id),0)::text AS line_authorized,
                coalesce(sum(f.amount_minor),0)::text AS order_authorized
              FROM priyopet_sales.order_lines l LEFT JOIN priyopet_workspace.web_return_requests x ON x.order_id=l.order_id
              LEFT JOIN priyopet_workspace.web_return_decisions f ON f.request_id=x.id WHERE l.id=${r.line_id} GROUP BY l.id`);
            if(data.amount>BigInt(cap.unit_price)*BigInt(r.units)||BigInt(cap.line_authorized)+data.amount>BigInt(cap.line_total)||
              BigInt(cap.order_authorized)+data.amount>BigInt(verified.amount))
              throw blocked('The proposed amount exceeds the item or verified order payment balance');
          }
          await tx.db.execute(sql`INSERT INTO priyopet_workspace.web_return_decisions(request_id,outcome,amount_minor,actor,note)
            VALUES(${id},${data.outcome},${data.amount.toString()},${person},${data.note})`);
        } else {
          if(!financial())throw Forbidden('Financial posting requires approved policies');
          if(!r.financial_outcome||r.financial_outcome==='declined')throw blocked('Obtain an authorization before recording settlement');
          if(r.posted_at)throw blocked('Settlement is already recorded');
          if(r.authorizer===person)throw Forbidden('Use a separate operator to record settlement evidence');
          const verified=await payment(tx,order.id);
          if(verified.reference.toUpperCase()===data.proof.toUpperCase())throw BadRequest('Payout evidence must differ from the original payment');
          const {rows}=await tx.db.execute(sql`INSERT INTO priyopet_workspace.web_return_postings(request_id,actor,proof)
            VALUES(${id},${person},${data.proof}) ON CONFLICT DO NOTHING RETURNING request_id`);
          if(!rows.length)throw blocked('This settlement evidence has already been recorded');
        }
        await auditWorkspace({tx,actor:person},'web_return.'+data.action,'web_return',id,
          {after:{action:data.action,...('outcome' in data?{outcome:data.outcome}:{})}});
        return {id};
      });
    },
  };
}

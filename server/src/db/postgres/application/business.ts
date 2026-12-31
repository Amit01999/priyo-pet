import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Forbidden } from '../../../errors/httpErrors.js';
import { calendarDate } from '../../../validators/primitives.js';
import { toCsv } from '../../../utils/csv.js';
import { hashToken } from '../../../utils/tokens.js';
import { mountInventory } from './inventory.js';
import { dispatchInventoryDigest, mountInventoryDigest } from './inventoryDigest.js';
import { mountBilling } from './billing.js';
import { workspacePdf } from './prescriptions.js';
import { auditWorkspace, first, label, operational, pagination, reception, uuid, type WorkspaceHandler } from './workspaceSupport.js';
import type { CommerceRepository } from '../commerce/repository.js';
import { appointmentNoticeAllowed, queueCallbackFallbacks, queuePreventiveReminders, reconcileExpiredClaims, reconcileProviderDelivery, reminderChoice } from './communicationQueue.js';
import { documentDeliveryApproved } from './documentDelivery.js';
import { customerReleaseApproved } from './customerPrivacy.js';
import { readDispatchPolicy,readOperatingPolicy } from './operatingPolicy.js';
import { collectSmsEvents,smsEventAllowed } from './smsEvents.js';
import type { DocumentLogoReader } from './documentBranding.js';
import { commissionAmountProjection, mountCommissionSettlements } from './commissionSettlements.js';

const channel = z.enum(['whatsapp','sms','email']);
const audience = z.enum(['care_reminder','operational','marketing']);
const locale = z.enum(['bn-BD','en-BD']);
export const commissionRange=z.object({from:calendarDate,to:calendarDate,format:z.enum(['json','csv','pdf']).default('json'),
  locale:z.enum(['en-BD','bn-BD']).default('en-BD'),
  doctorId:z.string().regex(/^[\da-f]{24}$/).optional(),serviceCode:z.string().trim().min(1).max(32).optional(),
  breakdown:z.enum(['doctor','rate','invoice']).default('doctor'),
}).strict().refine(r=>r.from<=r.to&&Date.parse(r.to)-Date.parse(r.from)<=366*86_400_000,'Choose a date range of at most 366 days');
const managers = operational;
const contactRoles = [...reception,...operational];
type DispatchPolicy={fallbackOrder?:readonly ('email'|'sms')[];channels?:readonly z.infer<typeof channel>[];callbackDelaySeconds?:number;manorEvents?:boolean};

export type MessageTransport = {
  send(input: { channel: z.infer<typeof channel>; destination: string; template: string;
    body: string; locale: z.infer<typeof locale>; idempotencyKey: string; document?:{filename:string;content:Buffer} }): Promise<{
      status: 'sent'|'failed'|'uncertain'; reference?: string; retryable?:boolean;
    }>;
};

/** An operator-owned integration can call this with a provider. No provider is attached to the isolated application. */
export async function dispatchWorkspaceJob(repository: CommerceRepository, transport: MessageTransport,
  policy: DispatchPolicy = {}) {
  if(policy.channels?.length===0)return false;
  const next = await repository.transact(async ({db}) => {
    const rows = await db.execute<{ id:string }>(sql`WITH picked AS (
      SELECT id FROM priyopet_workspace.message_jobs WHERE status='queued' AND due_at<=now()
      ${policy.channels?sql`AND channel IN (${sql.join(policy.channels.map(value=>sql`${value}`),sql`,`)})`:sql``}
      AND (channel<>'sms' OR (dedup_key LIKE 'manor:%')=${Boolean(policy.manorEvents)})
      ORDER BY due_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE priyopet_workspace.message_jobs j SET status='working',claim_until=now()+interval '2 minutes',attempt_count=attempt_count+1
      FROM picked WHERE j.id=picked.id RETURNING j.id`);
    return rows.rows[0];
  });
  if (!next) return false;
  await repository.transact(async (tx) => {
    const job = await first<{ id:string; client_id:string; channel:z.infer<typeof channel>; locale:z.infer<typeof locale>; purpose:string;
      template_code:string; fallback_root:string|null; fallback_rank:number; appointment_id:string|null;
      appointment_revision:number|null; appointment_guard:string|null; preventive_id:string|null; attempt_count:number; dedup_key:string }>(
      tx,sql`SELECT id,client_id,channel,locale,purpose,template_code,fallback_root,fallback_rank,appointment_id,
      appointment_revision,appointment_guard,preventive_id,attempt_count,dedup_key FROM priyopet_workspace.message_jobs
      WHERE id=${next.id} AND status='working' AND claim_until>now() FOR UPDATE`);
    const appointmentAllowed=!job.appointment_id || (
      (await tx.db.execute(sql`SELECT a.id FROM priyopet_workspace.clinic_appointments a JOIN priyopet_workspace.pets p ON p.id=a.pet_id
        WHERE a.id=${job.appointment_id} AND a.revision=${job.appointment_revision} AND a.status=${job.appointment_guard}
          AND p.client_id=${job.client_id} AND p.archived_at IS NULL FOR SHARE OF a`)).rows.length>0 &&
      await appointmentNoticeAllowed(tx,job));
    const client = await first<{phone:string;whatsapp:string;email:string|null;archived_at:Date|null}>(tx,sql`
      SELECT phone,coalesce(whatsapp_phone,phone) AS whatsapp,email,archived_at
      FROM priyopet_workspace.clients WHERE id=${job.client_id} FOR UPDATE`);
    const preventiveAllowed=!job.preventive_id||(
      process.env.PRIYOPET_SQL_REMINDER_POLICY_APPROVED==='1'&&
      (await tx.db.execute(sql`SELECT id FROM priyopet_workspace.current_preventive_due
        WHERE id=${job.preventive_id} AND client_id=${job.client_id}
          AND due_on>=(now() AT TIME ZONE 'Asia/Dhaka')::date`)).rows.length>0
    );
    const consent = await tx.db.execute<{ allowed:boolean }>(sql`SELECT allowed FROM priyopet_workspace.consent_events
      WHERE client_id=${job.client_id} AND channel=${job.channel} AND purpose=${job.purpose} ORDER BY id DESC LIMIT 1`);
    const templates = await tx.db.execute<{ body:string; provider_template:string|null }>(sql`SELECT body,provider_template
      FROM priyopet_workspace.message_templates WHERE code=${job.template_code} AND channel=${job.channel} AND locale=${job.locale}
        AND approved_at IS NOT NULL AND retired_at IS NULL ORDER BY version DESC LIMIT 1`);
    const template = templates.rows[0];
    const destination=job.channel==='email'?client.email:job.channel==='whatsapp'?client.whatsapp:client.phone;
    let outcome: 'sent'|'failed'|'uncertain'|'blocked' = 'blocked';
    let reference: string | undefined;
    let retryable=false;
    const addressKey=destination&&hashToken(job.channel+':'+destination.toLowerCase());
    if(addressKey) await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30915,hashtext(${addressKey}))`);
    const suppressed=addressKey && (await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.channel_suppressions
      WHERE channel=${job.channel} AND destination_digest=${addressKey}`)).rows.length;
    const privateDocument=job.dedup_key.startsWith('document:');
    const inboxReply=job.dedup_key.startsWith('inbound-reply:');
    const parentFailed=!job.fallback_root||(await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.message_jobs
      WHERE id=${job.fallback_root} AND client_id=${job.client_id} AND status='failed'
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.message_jobs sibling WHERE sibling.fallback_root=${job.fallback_root}
        AND sibling.id<>${job.id} AND sibling.status IN('submitted','confirmed')) FOR SHARE`)).rows.length>0;
    const replyAllowed=!inboxReply||(process.env.PRIYOPET_SQL_CAPTURE_INBOUND_APPROVED==='1'&&addressKey&&destination&&
      (await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.inbound_messages WHERE id=${inboxReply?job.dedup_key.slice(14):''}
        AND client_id=${job.client_id} AND destination_digest=${addressKey} AND expires_at>now()
        AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients c WHERE c.id<>${job.client_id}
          AND coalesce(c.whatsapp_phone,c.phone)=${destination} AND c.archived_at IS NULL)`)).rows.length>0);
    let document:{filename:string;content:Buffer}|undefined;
    if(privateDocument&&documentDeliveryApproved()&&addressKey&&destination&&job.channel!=='sms') {
      const field=job.channel==='email'?sql`email`:sql`coalesce(whatsapp_phone,phone)`;
      const payload=await tx.db.execute<{filename:string;content:Buffer}>(sql`SELECT filename,payload AS content
        FROM priyopet_workspace.document_delivery_payloads p WHERE p.job_id=${job.id}
          AND p.expires_at>now() AND p.destination_digest=${addressKey}
          AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients c WHERE c.id<>${job.client_id}
            AND c.archived_at IS NULL AND lower(${field})=${destination.toLowerCase()})`);
      document=payload.rows[0];
    }
    const available=await readDispatchPolicy(tx);
    const eventAllowed=job.channel!=='sms'||!policy.manorEvents||await smsEventAllowed(tx,job);
    if (eventAllowed && available[job.channel] && appointmentAllowed && preventiveAllowed && replyAllowed && parentFailed && !suppressed && !client.archived_at &&
        consent.rows[0]?.allowed && destination && template && (!privateDocument||document)) {
      try {
        await tx.db.execute(sql`SELECT set_config('idle_in_transaction_session_timeout','35s',true)`);
        const result = await transport.send({ channel:job.channel,destination,template:template.provider_template ?? job.template_code,
          body:template.body,locale:job.locale,idempotencyKey:job.id,document });
        outcome=result.status;
        reference=result.reference && result.reference.length<=200 ? result.reference : undefined;
        retryable=result.status==='failed' && result.retryable===true;
      } catch {
        outcome='uncertain';
      }
    }
    if(reference&&outcome==='sent') await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30917,hashtext(${job.channel+':'+reference}))`);
    const retry=retryable&&job.attempt_count<=3;
    const status=retry?'queued':outcome==='sent'?'submitted':outcome;
    await tx.db.execute(sql`UPDATE priyopet_workspace.message_jobs
      SET status=${status},claim_until=NULL,due_at=CASE WHEN ${retry} THEN now()+make_interval(secs=>${60*2**Math.min(job.attempt_count-1,2)}) ELSE due_at END
      WHERE id=${job.id}`);
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.message_attempts(job_id,outcome,provider_reference) VALUES
      (${job.id},${outcome},${reference ?? null})`);
    if(reference&&outcome==='sent') await reconcileProviderDelivery(tx,job.channel,reference);
    if(privateDocument&&!retry)await tx.db.execute(sql`DELETE FROM priyopet_workspace.document_delivery_payloads WHERE job_id=${job.id}`);
    // Failover requires a definitive rejection, an approved channel order and fresh consent on the next dispatch.
    const order = [...new Set(policy.fallbackOrder ?? [])];
    if (outcome==='failed' && !retry && !privateDocument && !inboxReply && (job.channel==='whatsapp'||job.fallback_root)) {
      const root=job.fallback_root ?? job.id;
      for (const [index,fallback] of order.entries()) {
        if (index<job.fallback_rank || fallback===job.channel) continue;
        const address=fallback==='email'?client.email:client.phone;
        if(!address) continue;
        const permitted=await tx.db.execute<{allowed:boolean}>(sql`SELECT allowed FROM priyopet_workspace.consent_events
          WHERE client_id=${job.client_id} AND channel=${fallback} AND purpose=${job.purpose} ORDER BY id DESC LIMIT 1`);
        if(!permitted.rows[0]?.allowed) continue;
        const configured=await tx.db.execute(sql`SELECT code FROM priyopet_workspace.message_templates
          WHERE code=${job.template_code} AND channel=${fallback} AND locale=${job.locale}
          AND approved_at IS NOT NULL AND retired_at IS NULL LIMIT 1`);
        if(!configured.rows.length) continue;
        await tx.db.execute(sql`INSERT INTO priyopet_workspace.message_jobs(client_id,dedup_key,channel,purpose,template_code,
          locale,due_at,fallback_root,fallback_rank,appointment_id,appointment_revision,appointment_guard,preventive_id)
          VALUES (${job.client_id},${root+':fallback:'+fallback},${fallback},${job.purpose},${job.template_code},${job.locale},now(),${root},${index+1},
            ${job.appointment_id},${job.appointment_revision},${job.appointment_guard},${job.preventive_id})
          ON CONFLICT (dedup_key) DO NOTHING`);
        break;
      }
    }
  });
  return true;
}

export async function runWorkspaceDispatchBatch(repository:CommerceRepository,transport:MessageTransport,
  policy:DispatchPolicy,limit=20) {
  if(process.env.PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED!=='1') throw Forbidden('Outbound dispatch is not configured');
  if(policy.callbackDelaySeconds!==undefined){
    const delay=z.number().int().min(60).max(3600).parse(policy.callbackDelaySeconds);
    const fallback=[...new Set(policy.fallbackOrder??[])].filter(channel=>!policy.channels||policy.channels.includes(channel));
    await repository.transact(tx=>queueCallbackFallbacks(tx,fallback,delay));
  }
  if(policy.manorEvents) await repository.transact(collectSmsEvents);
  let processed=0;
  const maximum=Math.min(100,Math.max(1,limit));
  if((!policy.channels||policy.channels.includes('email'))&&process.env.PRIYOPET_SQL_INVENTORY_DIGEST_APPROVED==='1'&&
    await dispatchInventoryDigest(repository,transport))processed++;
  for(;processed<maximum;processed++) {
    if(!await dispatchWorkspaceJob(repository,transport,policy))break;
  }
  return processed;
}

export function mountBusiness(app: Express, api: string, handle: WorkspaceHandler,documentLogo?:DocumentLogoReader) {
  mountInventory(app,api,handle);
  mountInventoryDigest(app,api,handle);
  mountBilling(app,api,handle,documentLogo);

  app.get(api+'/dashboard',handle([...contactRoles,'doctor'],async ({tx,actor,role}) => {
    const appointmentScope=role==='doctor'?sql`AND doctor_id=${actor}`:sql``;
    const queue=await tx.db.execute(sql`SELECT status,count(*)::int AS count FROM priyopet_workspace.clinic_appointments
      WHERE (starts_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date ${appointmentScope} GROUP BY status ORDER BY status`);
    if (!managers.includes(role)) {
      const work=role==='doctor'?(await first(tx,sql`SELECT
        count(*) FILTER(WHERE v.finalized_at IS NULL)::int AS open_visits,
        count(*) FILTER(WHERE v.finalized_at IS NOT NULL)::int AS finalized_visits
        FROM priyopet_workspace.visits v JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
        WHERE a.doctor_id=${actor} AND (a.starts_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date`)):
        (await first(tx,sql`SELECT
         (SELECT count(*)::int FROM priyopet_workspace.invoices WHERE created_by=${actor} AND status='draft') AS own_drafts,
         (SELECT count(*)::int FROM priyopet_workspace.cash_sessions WHERE cashier=${actor} AND closed_at IS NULL) AS own_open_drawers,
         (SELECT count(*)::int FROM priyopet_workspace.message_jobs j JOIN priyopet_workspace.clients c ON c.id=j.client_id
           WHERE c.created_by=${actor} AND j.status IN('failed','uncertain')) AS own_messages_to_review`));
      return {appointments:queue.rows,work};
    }
    const inventory = await first(tx,sql`SELECT count(*)::int AS low_stock FROM priyopet_workspace.medicines m
      WHERE m.archived_at IS NULL AND m.low_units > (SELECT coalesce(sum(on_hand),0) FROM priyopet_workspace.stock_lots
        WHERE medicine_id=m.id AND state='sellable' AND expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date)`);
    const expiryDays=(await readOperatingPolicy(tx)).value.expiryAlertDays;
    const expiring = await first(tx,sql`SELECT count(*)::int AS lots_due FROM priyopet_workspace.stock_lots WHERE on_hand>0
      AND expires_on <= (now() AT TIME ZONE 'Asia/Dhaka')::date + ${expiryDays}::int`);
    const finance = await first(tx,sql`SELECT
      coalesce((SELECT sum(total_minor) FROM priyopet_workspace.invoices WHERE status='issued'
        AND (issued_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS issued_minor,
      coalesce((SELECT sum(amount_minor) FROM priyopet_workspace.receipts
        WHERE (recorded_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS receipts_minor,
      coalesce((SELECT sum(r.requested_minor) FROM priyopet_workspace.refund_requests r JOIN priyopet_workspace.refund_decisions d
        ON d.request_id=r.id WHERE d.approved AND (d.decided_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS refunds_minor`);
    return { appointments:queue.rows,inventory:{...inventory,...expiring},finance };
  }));
  app.get(api+'/comms',handle(contactRoles,async ({tx,req,role,actor}) => {
    const query=pagination.parse(req.query);
    const filter=z.enum(['all','review']).default('all').parse(req.query.filter);
    return (await tx.db.execute(sql`SELECT j.id,j.client_id,j.channel,j.purpose,j.status,j.due_at,j.attempt_count
      FROM priyopet_workspace.message_jobs j JOIN priyopet_workspace.clients c ON c.id=j.client_id
      WHERE true ${role==='receptionist' ? sql`AND c.created_by=${actor}` : sql``}
      ${filter==='review'?sql`AND j.status IN ('failed','uncertain')`:sql``}
      ORDER BY j.due_at DESC,j.id LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`)).rows;
  }));
  app.get(api+'/comms/inbox',handle(contactRoles,async({tx,req,role,actor})=>{
    if(process.env.PRIYOPET_SQL_CAPTURE_INBOUND_APPROVED!=='1')return {enabled:false,messages:[],templates:[]};
    const p=pagination.parse(req.query);
    const messages=await tx.db.execute(sql`SELECT m.id,c.name AS client,m.body,m.received_at,j.status AS reply_status
      FROM priyopet_workspace.inbound_messages m JOIN priyopet_workspace.clients c ON c.id=m.client_id
      LEFT JOIN priyopet_workspace.message_jobs j ON j.dedup_key='inbound-reply:'||m.id::text
      WHERE m.expires_at>now() AND c.archived_at IS NULL
      ${role==='receptionist'?sql`AND c.created_by=${actor}`:sql``}
      ORDER BY m.received_at DESC,m.id LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`);
    const templates=await tx.db.execute(sql`SELECT DISTINCT code FROM priyopet_workspace.message_templates
      WHERE channel='whatsapp' AND approved_at IS NOT NULL AND retired_at IS NULL ORDER BY code LIMIT 100`);
    return {enabled:true,messages:messages.rows,templates:templates.rows};
  }));
  app.post(api+'/comms/inbox/:id/reply',handle(contactRoles,async(ctx)=>{
    if(process.env.PRIYOPET_SQL_CAPTURE_INBOUND_APPROVED!=='1'||process.env.PRIYOPET_SQL_TEMPLATE_POLICY_APPROVED!=='1')
      throw Forbidden('Reply templates require approved communication policies');
    const {tx,role,actor}=ctx;
    const id=uuid.parse(ctx.req.params.id);
    const {template}=z.object({template:label}).strict().parse(ctx.req.body);
    const c=await first<{id:string;locale:string;phone:string}>(tx,sql`SELECT c.id,c.locale,coalesce(c.whatsapp_phone,c.phone) AS phone
      FROM priyopet_workspace.inbound_messages m JOIN priyopet_workspace.clients c ON c.id=m.client_id
      WHERE m.id=${id} AND m.expires_at>now() AND c.archived_at IS NULL
      ${role==='receptionist'?sql`AND c.created_by=${actor}`:sql``} FOR SHARE OF c,m`);
    const key=hashToken('whatsapp:'+c.phone);
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30915,hashtext(${key}))`);
    const allowed=await first<{consent:boolean;template:boolean}>(tx,sql`SELECT
      EXISTS(SELECT 1 FROM priyopet_workspace.inbound_messages m WHERE id=${id} AND destination_digest=${key})
       AND coalesce((SELECT allowed FROM priyopet_workspace.consent_events WHERE client_id=${c.id} AND channel='whatsapp'
       AND purpose='operational' ORDER BY id DESC LIMIT 1),false)
       AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.channel_suppressions WHERE channel='whatsapp' AND destination_digest=${key})
       AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients duplicate WHERE duplicate.id<>${c.id}
         AND coalesce(duplicate.whatsapp_phone,duplicate.phone)=${c.phone}
         AND duplicate.archived_at IS NULL) AS consent,
      EXISTS(SELECT 1 FROM priyopet_workspace.message_templates WHERE code=${template} AND channel='whatsapp'
       AND locale=${c.locale} AND approved_at IS NOT NULL AND retired_at IS NULL) AS template`);
    if(!allowed.consent||!allowed.template)throw Forbidden('A unique consenting destination and approved template are required');
    const dedup='inbound-reply:'+id;
    const save=await tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.message_jobs(client_id,dedup_key,channel,purpose,template_code,locale,due_at)
      VALUES(${c.id},${dedup},'whatsapp','operational',${template},${c.locale},now()) ON CONFLICT(dedup_key) DO NOTHING RETURNING id`);
    if(!save.rows.length)return first(tx,sql`SELECT id,status FROM priyopet_workspace.message_jobs WHERE dedup_key=${dedup}`);
    await auditWorkspace(ctx,'message.reply_queued','communication',save.rows[0].id);
    return {...save.rows[0],status:'queued'};
  },202));
  app.get(api+'/comms/:id/attempts',handle(contactRoles,async (ctx)=>{
    const {tx,req,actor,role}=ctx;
    const id=uuid.parse(req.params.id);
    await first(tx,sql`SELECT j.id FROM priyopet_workspace.message_jobs j JOIN priyopet_workspace.clients c ON c.id=j.client_id
      WHERE j.id=${id} ${role==='receptionist'?sql`AND c.created_by=${actor}`:sql``}`);
    return (await tx.db.execute(sql`SELECT * FROM (
      SELECT 'attempt-'||a.id AS id,a.outcome,a.issued_at FROM priyopet_workspace.message_attempts a WHERE a.job_id=${id}
      UNION ALL SELECT DISTINCT 'provider-'||e.status||'-'||e.recorded_at::text,e.status,e.recorded_at
        FROM priyopet_workspace.message_attempts a JOIN priyopet_workspace.message_jobs j ON j.id=a.job_id
        JOIN priyopet_workspace.provider_delivery_events e ON e.channel=j.channel AND e.provider_reference=a.provider_reference
        WHERE a.job_id=${id} AND a.outcome='sent'
    ) history ORDER BY issued_at DESC,id DESC LIMIT 100`)).rows;
  }));
  app.post(api+'/clients/:id/consent',handle(reception,async (ctx) => {
    const id=uuid.parse(ctx.req.params.id);
    const input=z.object({ channel,purpose:audience,allowed:z.boolean() }).strict().parse(ctx.req.body);
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL FOR UPDATE`);
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.consent_events(client_id,channel,purpose,allowed,staff_id)
      VALUES (${id},${input.channel},${input.purpose},${input.allowed},${ctx.actor})`);
    await auditWorkspace(ctx,'consent.recorded','client',id);
    return { id };
  },201));
  app.post(api+'/comms/reminders',handle(managers,async (ctx) => {
    if (process.env.PRIYOPET_SQL_REMINDER_POLICY_APPROVED!=='1') throw Forbidden('Reminder policy is awaiting owner approval');
    const queued=await queuePreventiveReminders(ctx.tx,reminderChoice.parse(ctx.req.body));
    await auditWorkspace(ctx,'reminders.queued','job');
    return { queued };
  },201));
  app.post(api+'/comms/reconcile',handle(managers,async (ctx) => {
    const requiresReview=await reconcileExpiredClaims(ctx.tx);
    await auditWorkspace(ctx,'message.reconciled','job');
    return { requiresReview };
  }));
  app.get(api+'/commission-rates',handle(managers,async ({tx})=>(await tx.db.execute(sql`SELECT r.id,a.name AS doctor,r.service_code,
    r.basis_points,r.effective_on FROM priyopet_workspace.commission_rates r
    JOIN priyopet_identity.accounts a ON a.id=r.doctor_id ORDER BY r.effective_on DESC,r.id LIMIT 150`)).rows));
  app.post(api+'/commission-rates',handle(managers,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_COMMISSION_BASIS!=='issued_service_net') throw Forbidden('Commission basis and rounding are awaiting approval');
    const input=z.object({ doctorId:z.string().regex(/^[\da-f]{24}$/),serviceCode:label,basisPoints:z.number().int().min(0).max(10000),
      effectiveOn:calendarDate }).strict().parse(ctx.req.body);
    const doctor=await first<{id:string}>(ctx.tx,sql`SELECT id FROM priyopet_identity.accounts
      WHERE public_id=${input.doctorId} AND staff_role='doctor' AND active AND archived_at IS NULL`);
    const service=await first<{code:string}>(ctx.tx,sql`SELECT code FROM priyopet_workspace.service_catalogue
      WHERE code=${input.serviceCode.toUpperCase()} AND active`);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.commission_rates
      (doctor_id,service_code,basis_points,effective_on,approved_by) VALUES
      (${doctor.id},${service.code},${input.basisPoints},${input.effectiveOn},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'commission.rate_recorded','commission_rate',row.id);
    return row;
  },201));
  mountCommissionSettlements(app,api,handle);
  app.get(api+'/reports/commissions',handle(managers,async (ctx)=>{
    const p = commissionRange.parse(ctx.req.query);
    const byInvoice=p.breakdown==='invoice';
    const byRate=p.breakdown!=='doctor';
    const summary=await ctx.tx.db.execute<{id:string;doctor:string;visits:string;basis:string;commission:string;
      adjustment:string;paid:string;payable:string;
      service?:string;rate_bps?:number;rate_date?:string;invoice_number?:string|null;issued_on?:string|null}>(sql`
      SELECT a.public_id${byRate?sql`||':'||r.id::text`:sql``}${byInvoice?sql`||':'||i.id::text`:sql``} AS id,a.name AS doctor,
      count(DISTINCT i.visit_id)::text AS visits,sum(e.basis_minor)::text AS basis,sum(e.amount_minor)::text AS commission,
      sum(ledger.correction)::text AS adjustment,sum(ledger.paid)::text AS paid,
      sum(e.amount_minor+ledger.correction-ledger.paid)::text AS payable
      ${byRate?sql`,r.service_code AS service,e.basis_points AS rate_bps,r.effective_on::text AS rate_date`:sql``}
      ${byInvoice?sql`,i.number AS invoice_number,(i.issued_at AT TIME ZONE 'Asia/Dhaka')::date::text AS issued_on`:sql``}
      FROM priyopet_workspace.commission_entries e JOIN priyopet_workspace.commission_rates r ON r.id=e.rate_id
      JOIN priyopet_identity.accounts a ON a.id=r.doctor_id JOIN priyopet_workspace.invoice_lines l ON l.id=e.line_id
      JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
      CROSS JOIN LATERAL (${commissionAmountProjection} WHERE r.entry_id=e.id
        AND d.decided_at < ( (${p.to}::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')) ledger
      WHERE e.posted_at >= (${p.from}::date::timestamp AT TIME ZONE 'Asia/Dhaka')
        AND e.posted_at < ((${p.to}::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')
      ${p.doctorId?sql`AND a.public_id=${p.doctorId}`:sql``}
      ${p.serviceCode?sql`AND r.service_code=${p.serviceCode.toUpperCase()}`:sql``}
      GROUP BY a.id,a.name${byRate?sql`,r.id,r.service_code,r.effective_on,e.basis_points`:sql``}${byInvoice?sql`,i.id`:sql``}
      ORDER BY a.name,a.id${byRate?sql`,r.service_code,r.effective_on,e.basis_points`:sql``}${byInvoice?sql`,i.issued_at,i.id`:sql``}`);
    await auditWorkspace(ctx,'report.viewed','commissions');
    if(p.format==='json')return summary.rows;
    const bn=p.locale==='bn-BD';
    const columns=[{key:'doctor',header:bn?'চিকিৎসক':'Doctor'},
      ...(byInvoice?[{key:'invoice_number',header:bn?'চালান নম্বর':'Invoice number'},{key:'issued_on',header:bn?'চালানের তারিখ':'Invoice date'}]:[]),
      ...(byRate?[{key:'service',header:bn?'সেবা':'Service'},{key:'rate_bps',header:bn?'হার (বেসিস পয়েন্ট)':'Rate (basis points)'},
        {key:'rate_date',header:bn?'কার্যকর তারিখ':'Rate effective date'}]:[]),
      ...(!byInvoice?[{key:'visits',header:bn?'পরামর্শ':'Visits'}]:[]),
      {key:'basis',header:bn?'স্বীকৃত হিসাবের ভিত্তি (পয়সা)':'Recognized basis (poisha)'},
      {key:'commission',header:bn?'মূল কমিশন (পয়সা)':'Original commission (poisha)'},
      {key:'adjustment',header:bn?'সমন্বয় (পয়সা)':'Corrections (poisha)'},
      {key:'paid',header:bn?'পরিশোধিত (পয়সা)':'Paid (poisha)'},
      {key:'payable',header:bn?'বকেয়া কমিশন (পয়সা)':'Payable (poisha)'}];
    if(p.format==='pdf'){
      ctx.res.set({'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="commissions.pdf"'});
      return workspacePdf(bn?'চিকিৎসকের কমিশন':'Doctor commissions',[p.from+' – '+p.to,
        ...(p.serviceCode?[p.serviceCode.toUpperCase()]:[]),
        columns.map(item=>item.header).join(' · '),
        ...summary.rows.map(row=>columns.map(item=>row[item.key as keyof typeof row]).join(' · '))]);
    }
    ctx.res.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="commissions.csv"'});
    return Buffer.from('\uFEFF'+toCsv(summary.rows,columns));
  }));
  app.get(api+'/comms/templates',handle(managers,async ({tx})=>(await tx.db.execute(sql`
    SELECT code,version,channel,locale,approved_at,retired_at FROM priyopet_workspace.message_templates
    ORDER BY code,channel,locale,version DESC LIMIT 150`)).rows));
  app.post(api+'/comms/templates',handle(managers,async (ctx)=>{
    const input=z.object({code:label,channel,locale,body:z.string().trim().min(2).max(4000),providerTemplate:label.optional(),approve:z.boolean().default(false)}).strict()
      .parse(ctx.req.body);
    if(input.approve&&process.env.PRIYOPET_SQL_TEMPLATE_POLICY_APPROVED!=='1') throw Forbidden('Message template approval is awaiting provider and owner review');
    if(input.approve&&input.channel==='whatsapp'&&!input.providerTemplate) throw BadRequest('Use the provider-approved WhatsApp template identifier');
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30913,hashtext(${[input.code,input.channel,input.locale].join(':')}))`);
    const row=await first(ctx.tx,sql`INSERT INTO priyopet_workspace.message_templates(code,version,channel,locale,body,provider_template,approved_at)
      SELECT ${input.code},coalesce(max(version),0)+1,${input.channel},${input.locale},${input.body},${input.providerTemplate??null},
      CASE WHEN ${input.approve} THEN now() ELSE NULL END
      FROM priyopet_workspace.message_templates WHERE code=${input.code} AND channel=${input.channel} AND locale=${input.locale}
      RETURNING code,version,approved_at`);
    await auditWorkspace(ctx,'message_template.versioned','template');
    return row;
  },201));
  app.get(api+'/backups',handle(['admin','superadmin'],async ({tx})=>(await tx.db.execute(sql`SELECT artifact_key,created_at,retain_until,verified_at,restored_at,
    separate_copy_at,local_pruned_at
    FROM priyopet_workspace.backup_runs ORDER BY created_at DESC LIMIT 150`)).rows));

  app.get(api+'/data-requests',handle(['admin','superadmin'],async ({tx,req})=>{
    const page=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT r.id,r.kind,r.status,r.created_at,r.reviewed_at,c.name AS client,
      ${customerReleaseApproved()} AS release_enabled,x.expires_at AS release_expires_at,w.withdrawn_at AS release_withdrawn_at,
      CASE WHEN r.customer_requested_by IS NULL THEN 'staff' ELSE 'customer' END AS origin
      FROM priyopet_workspace.data_requests r JOIN priyopet_workspace.clients c ON c.id=r.client_id
      LEFT JOIN priyopet_workspace.customer_export_releases x ON x.request_id=r.id
      LEFT JOIN priyopet_workspace.customer_export_withdrawals w ON w.request_id=r.id
      ORDER BY r.created_at DESC,r.id
      LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api+'/data-requests/:id/customer-release',handle(['admin','superadmin'],async(ctx)=>{
    if(!customerReleaseApproved())throw Forbidden('Customer release requires an approved privacy policy');
    const id=uuid.parse(ctx.req.params.id);
    const body=z.object({confirmed:z.literal(true),lifetimeHours:z.number().int().min(1).max(168)}).strict().parse(ctx.req.body);
    const max=z.coerce.number().int().min(1).max(168).parse(process.env.PRIYOPET_SQL_EXPORT_MAX_HOURS);
    if(body.lifetimeHours>max)throw BadRequest('The release lifetime exceeds approved policy');
    const {tx,actor}=ctx;
    const row=await first<{customer_requested_by:string;reviewed_by:string}>(tx,sql`SELECT d.customer_requested_by,d.reviewed_by
      FROM priyopet_workspace.data_requests d JOIN priyopet_workspace.clients c ON c.id=d.client_id
      WHERE d.id=${id} AND d.kind='export' AND d.status IN ('approved','processed') AND c.linked_customer=d.customer_requested_by
        AND c.archived_at IS NULL FOR UPDATE OF d FOR SHARE OF c`);
    if(row.reviewed_by===actor)throw Forbidden('Use a separate operator to release this export');
    const saved=await first(tx,sql`INSERT INTO priyopet_workspace.customer_export_releases(request_id,customer_id,authorized_by,expires_at)
      VALUES(${id},${row.customer_requested_by},${actor},now()+make_interval(hours=>${body.lifetimeHours}))
      ON CONFLICT DO NOTHING RETURNING request_id AS id,expires_at`,'A release already exists for this request');
    await auditWorkspace(ctx,'data_request.customer_release','data_request',id);
    return saved;
  },201));
  app.post(api+'/data-requests/:id/withdraw-release',handle(['admin','superadmin'],async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    z.object({confirmed:z.literal(true)}).strict().parse(ctx.req.body);
    await first(ctx.tx,sql`SELECT d.id FROM priyopet_workspace.data_requests d
      JOIN priyopet_workspace.customer_export_releases r ON r.request_id=d.id WHERE d.id=${id} FOR UPDATE OF d`);
    const result=await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.customer_export_withdrawals(request_id,withdrawn_by)
      VALUES(${id},${ctx.actor}) ON CONFLICT DO NOTHING RETURNING request_id`);
    if(result.rows.length)await auditWorkspace(ctx,'data_request.customer_release_withdrawn','data_request',id);
    return {id};
  }));
  app.post(api+'/data-requests/:id/review',handle(['admin','superadmin'],async (ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const decision=z.object({status:z.enum(['approved','declined']),note:label,identityChecked:z.literal(true)}).strict().parse(ctx.req.body);
    if(decision.status==='approved'&&process.env.PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED!=='1')
      throw Forbidden('Privacy request fulfillment awaits retention and authority approval');
    const row=await first<{requested_by:string|null;status:string}>(ctx.tx,sql`SELECT requested_by,status FROM priyopet_workspace.data_requests WHERE id=${id} FOR UPDATE`);
    if(row.requested_by===ctx.actor||row.status!=='review') throw BadRequest('Use a distinct reviewer on an open request');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.data_requests SET status=${decision.status},reviewed_by=${ctx.actor},
      reviewed_at=now(),review_note=${decision.note} WHERE id=${id}`);
    await auditWorkspace(ctx,'data_request.reviewed','data_request',id);
    return {id,status:decision.status};
  }));
  app.post(api+'/data-requests/:id/contact-export',handle(['admin','superadmin'],async (ctx)=>{
    if(process.env.PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED!=='1') throw Forbidden('Privacy request fulfillment awaits retention and authority approval');
    const id=uuid.parse(ctx.req.params.id);
    const row=await first<{client_id:string}>(ctx.tx,sql`SELECT client_id FROM priyopet_workspace.data_requests WHERE id=${id}
      AND kind='export' AND status IN ('approved','processed') FOR UPDATE`);
    const client=await first(ctx.tx,sql`SELECT name,phone,whatsapp_phone,email,address,locale FROM priyopet_workspace.clients WHERE id=${row.client_id}`);
    const pets=await ctx.tx.db.execute(sql`SELECT name,species,breed,sex,birth_date,color,microchip FROM priyopet_workspace.pets WHERE client_id=${row.client_id} ORDER BY name,id`);
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.data_requests SET status='processed' WHERE id=${id}`);
    await auditWorkspace(ctx,'data_request.contact_exported','data_request',id);
    ctx.res.set({ 'Content-Type':'application/json','Content-Disposition':'attachment; filename="approved-contact-export.json"' });
    return Buffer.from(JSON.stringify({scope:'client contact information and pet demographics',client,pets:pets.rows},null,2));
  }));
  app.post(api+'/comms/emergency',handle(managers,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_EMERGENCY_POLICY_APPROVED!=='1') throw Forbidden('Emergency messaging policy is awaiting approval');
    const input=z.object({doctorId:z.string().regex(/^[a-f\d]{24}$/),date:calendarDate,channel,template:label,confirmed:z.literal(true)}).strict()
      .parse(ctx.req.body);
    const doctor=await first<{id:string}>(ctx.tx,sql`SELECT id FROM priyopet_identity.accounts
      WHERE public_id=${input.doctorId} AND staff_role='doctor' AND active`);
    const {rows}=await ctx.tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.emergency_notices(doctor_id,business_day,created_by)
      VALUES (${doctor.id},${input.date},${ctx.actor}) ON CONFLICT (doctor_id,business_day) DO NOTHING RETURNING id`);
    if(!rows[0]) throw BadRequest('An emergency notice already exists for this doctor and day');
    const notice=rows[0];
    const queued=await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.message_jobs(client_id,dedup_key,channel,purpose,template_code,locale,due_at)
      SELECT DISTINCT c.id,${notice.id}::text||':'||c.id,${input.channel},'operational',${input.template},c.locale,now()
      FROM priyopet_workspace.clinic_appointments a JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      JOIN priyopet_workspace.clients c ON c.id=p.client_id
      WHERE a.doctor_id=${doctor.id} AND (a.starts_at AT TIME ZONE 'Asia/Dhaka')::date=${input.date}::date AND a.status='scheduled'
        AND c.archived_at IS NULL AND EXISTS(SELECT 1 FROM priyopet_workspace.message_templates t WHERE t.code=${input.template}
          AND t.channel=${input.channel} AND t.locale=c.locale AND t.approved_at IS NOT NULL AND t.retired_at IS NULL)
      ON CONFLICT(dedup_key) DO NOTHING RETURNING id`);
    if(!queued.rows.length) throw BadRequest('No eligible appointments have an approved template for this channel');
    await auditWorkspace(ctx,'emergency.queued','notice',notice.id);
    return { notice:notice.id,queued:queued.rows.length };
  },201));

  app.post(api+'/clients/:id/data-requests',handle(reception,async (ctx) => {
    const id=uuid.parse(ctx.req.params.id);
    const input=z.object({ kind:z.enum(['export','erasure']) }).strict().parse(ctx.req.body);
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL`);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.data_requests(client_id,kind,requested_by)
      VALUES (${id},${input.kind},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'data_request.created','data_request',row.id);
    return row;
  },201));
}

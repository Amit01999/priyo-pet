import type {Express} from 'express';
import {sql,type SQL} from 'drizzle-orm';
import {z} from 'zod';
import {BadRequest} from '../../../errors/httpErrors.js';
import type {Scope} from '../commerce/repository.js';
import {auditWorkspace,readWorkspaceRecord,saveWorkspaceRecord,uuid,type WorkspaceHandler} from './workspaceSupport.js';

export const smsEvents=['order_update','payment_update','clinic_booking','clinic_reminder','campaign_registration',
  'campaign_reminder','vaccination_followup','checkup_followup','promotion'] as const;
type Event=typeof smsEvents[number];
const eventSchema=z.enum(smsEvents);
const key='manor_sms_events';
export const saveSmsEvents=z.object({revision:z.number().int().nonnegative(),enabled:z.array(eventSchema).max(smsEvents.length)}).strict();
const publicId=z.string().regex(/^[a-f0-9]{24}$/);
export const smsCampaignLink=z.object({campaignId:publicId,appointmentId:publicId,clientId:uuid}).strict();
const enabledSchema=z.partialRecord(eventSchema,z.string().datetime());
const template=(event:Event)=>'sms_'+event;
const purpose=(event:Event)=>event==='promotion'?'marketing':/reminder|followup/.test(event)?'care_reminder':'operational';
const settings=(tx:Scope)=>readWorkspaceRecord(tx,key,enabledSchema,{});
const campaignConsentLink=(id:string)=>'sms_campaign_link:'+id;
const campaignClient=sql`JOIN priyopet_workspace.workspace_settings l ON l.key='sms_campaign_link:'||a.public_id
  JOIN priyopet_workspace.clients c ON c.id::text=(l.value->>'clientId')
    AND right(c.phone,10)=right(regexp_replace(a.guardian_phone,'[^0-9]','','g'),10)`;

function approved(event:Event) {
  if(event.startsWith('clinic_') && process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED!=='1')return false;
  return purpose(event)!=='care_reminder'||process.env.PRIYOPET_SQL_REMINDER_POLICY_APPROVED==='1';
}

// Each source returns a stable business event key, a reviewed client identity,
// an eligibility time and an expiry. Reuse the same source immediately before send.
function source(event:Event):SQL {
  if(event==='order_update'||event==='payment_update'){
    const change=event==='order_update'?sql`SELECT id,order_id,occurred_at AS at FROM priyopet_sales.order_history`:
      sql`SELECT id,order_id,decision_at AS at FROM priyopet_sales.shop_payment_decisions WHERE NOT imported`;
    return sql`SELECT h.id::text AS ref,c.id AS client_id,h.at AS due,'infinity'::timestamptz AS expiry
      FROM (${change}) h JOIN priyopet_sales.orders o ON o.id=h.order_id
      JOIN priyopet_workspace.clients c ON c.linked_customer=o.owner_id
      ${event==='payment_update'?sql`UNION ALL
        SELECT 'campaign:'||a.id::text,c.id,p.decided_at,'infinity'::timestamptz
        FROM priyopet_campaign.campaign_payment_decisions p JOIN priyopet_campaign.appointments a ON a.id=p.appointment_id
        ${campaignClient} WHERE NOT p.imported AND NOT a.archived
        UNION ALL SELECT 'receipt:'||r.id::text,i.client_id,r.recorded_at,'infinity'::timestamptz
        FROM priyopet_workspace.receipts r JOIN priyopet_workspace.invoices i ON i.id=r.invoice_id WHERE i.status='issued'`:sql``}`;
  }
  if(event==='clinic_booking'||event==='clinic_reminder'){
    const due=event==='clinic_booking'?sql`coalesce(a.confirmed_at,a.created_at)`:sql`a.starts_at-interval '1 day'`;
    return sql`SELECT a.id::text || ':' || extract(epoch from a.starts_at)::text AS ref,p.client_id,${due} AS due,a.starts_at AS expiry
      FROM priyopet_workspace.clinic_appointments a JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      WHERE a.status='scheduled' AND p.archived_at IS NULL`;
  }
  if(event==='campaign_registration'||event==='campaign_reminder'){
    const starts=sql`(d.local_date+a.local_time::time) AT TIME ZONE 'Asia/Dhaka'`;
    return sql`SELECT a.id::text AS ref,c.id AS client_id,
      ${event==='campaign_registration'?sql`a.created_at`:sql`${starts}-interval '1 day'`} AS due,${starts} AS expiry
      FROM priyopet_campaign.appointments a JOIN priyopet_campaign.campaign_days d ON d.id=a.day_id
      ${campaignClient}
      WHERE a.active AND NOT a.archived AND a.status IN ('Pending','Confirmed') AND d.configured AND NOT d.closed`;
  }
  if(event==='promotion'){
    // Approval publishes a promotion only to the matching locale. Never broadcast
    // twice to a shared number or replay old promotions after a new opt-in.
    return sql`SELECT t.version::text||':'||c.id::text AS ref,c.id AS client_id,t.approved_at AS due,
      'infinity'::timestamptz AS expiry FROM (SELECT DISTINCT ON(locale) locale,version,approved_at
      FROM priyopet_workspace.message_templates WHERE code='sms_promotion' AND channel='sms'
      AND retired_at IS NULL AND approved_at IS NOT NULL ORDER BY locale,version DESC) t
      JOIN priyopet_workspace.clients c ON c.locale=t.locale AND c.created_at<=t.approved_at
      WHERE NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients other
        WHERE other.id<>c.id AND other.phone=c.phone AND other.archived_at IS NULL)`;
  }
  return sql`SELECT r.id::text AS ref,r.client_id, (r.due_on+time '09:00') AT TIME ZONE 'Asia/Dhaka' AS due,
    ((r.due_on+1)::timestamp AT TIME ZONE 'Asia/Dhaka') AS expiry FROM priyopet_workspace.current_preventive_due r
    WHERE r.category=${event==='vaccination_followup'?'vaccination':'checkup'}`;
}

export async function collectSmsEvents(tx:Scope){
  const policy=await settings(tx);
  let count=0;
  for(const event of smsEvents){
    const since=policy.value[event];
    if(!since||!approved(event))continue;
    const prefix='manor:'+event+':';
    const result=await tx.db.execute(sql`INSERT INTO priyopet_workspace.message_jobs
      (client_id,dedup_key,channel,purpose,template_code,locale,due_at)
      SELECT c.id,${prefix}::text||s.ref,'sms',${purpose(event)},${template(event)},c.locale,s.due
      FROM (${source(event)}) s JOIN priyopet_workspace.clients c ON c.id=s.client_id AND c.archived_at IS NULL
      WHERE s.due>=${since}::timestamptz AND s.due<=now() AND s.expiry>now()
      AND coalesce((SELECT allowed AND recorded_at<=s.due FROM priyopet_workspace.consent_events WHERE client_id=c.id AND channel='sms'
        AND purpose=${purpose(event)} ORDER BY id DESC LIMIT 1),false)
      AND EXISTS(SELECT 1 FROM priyopet_workspace.message_templates WHERE code=${template(event)} AND channel='sms'
        AND locale=c.locale AND approved_at IS NOT NULL AND retired_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.message_jobs j WHERE j.dedup_key=${prefix}::text||s.ref)
      ORDER BY s.due,s.ref LIMIT 100 ON CONFLICT(dedup_key) DO NOTHING RETURNING id`);
    count+=result.rows.length;
  }
  return count;
}

export async function smsEventAllowed(tx:Scope,job:{dedup_key:string;client_id:string;template_code:string}){
  const [,name,...ref]=job.dedup_key.split(':');
  const event=eventSchema.safeParse(name);
  if(!event.success||job.template_code!==template(event.data))return false;
  // Serialize with changes to the switches through the provider submission.
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,73)`);
  const since=(await settings(tx)).value[event.data];
  if(!since||!approved(event.data))return false;
  const {rows}=await tx.db.execute(sql`SELECT 1 FROM (${source(event.data)}) s
    WHERE s.ref=${ref.join(':')} AND s.client_id=${job.client_id} AND s.due>=${since}::timestamptz AND s.due<=now() AND s.expiry>now()
    AND (SELECT allowed AND recorded_at<=s.due FROM priyopet_workspace.consent_events
      WHERE client_id=s.client_id AND channel='sms' AND purpose=${purpose(event.data)} ORDER BY id DESC LIMIT 1)`);
  return !!rows.length;
}

export function mountSmsEvents(app:Express,api:string,handle:WorkspaceHandler){
  const path=api+'/settings/sms-events';
  app.get(path,handle(['superadmin','admin'],async({tx})=>settings(tx)));
  app.patch(path,handle(['superadmin','admin'],async ctx=>{
    const input=saveSmsEvents.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,73)`);
    const previous=await settings(ctx.tx);
    const now=new Date().toISOString();
    const value=Object.fromEntries(input.enabled.map(event=>[event,previous.value[event]??now]));
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,value);
    await auditWorkspace(ctx,'sms.events.updated','communication',undefined,{before:previous.value,after:value});
    return saved;
  }));
  app.post(path+'/campaign-link',handle(['superadmin','admin'],async ctx=>{
    const input=smsCampaignLink.parse(ctx.req.body);
    const matching=await ctx.tx.db.execute(sql`SELECT 1 FROM priyopet_campaign.appointments a
      JOIN priyopet_campaign.campaigns k ON k.id=a.campaign_id
      JOIN priyopet_workspace.clients c ON c.id=${input.clientId} AND c.archived_at IS NULL
      WHERE a.public_id=${input.appointmentId} AND k.public_id=${input.campaignId} AND a.active
      AND right(c.phone,10)=right(regexp_replace(a.guardian_phone,'[^0-9]','','g'),10)`);
    if(!matching.rows.length)throw BadRequest('Select the matching active campaign appointment and reviewed client');
    const saved=await saveWorkspaceRecord(ctx,campaignConsentLink(input.appointmentId),0,{clientId:input.clientId});
    await auditWorkspace(ctx,'sms.campaign_client_linked','client',input.clientId);
    return saved;
  }));
}

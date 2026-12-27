import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Scope } from '../commerce/repository.js';
import { label } from './workspaceSupport.js';

export const reminderChoice=z.object({
  channel:z.enum(['whatsapp','sms','email']),
  template:label,
}).strict();

type AppointmentNotice='booked'|'moved'|'completed';
const clinicMessagePolicy=z.object({
  channel:z.enum(['whatsapp','sms','email']),booked:label,moved:label,dayBefore:label,afterVisit:label,
  reminderTime:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),followupTime:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
});

export function approvedAppointmentMessaging() {
  if(process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED!=='1') return null;
  return clinicMessagePolicy.parse({channel:process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGE_CHANNEL,
    booked:process.env.PRIYOPET_SQL_APPOINTMENT_BOOKED_TEMPLATE,moved:process.env.PRIYOPET_SQL_APPOINTMENT_MOVED_TEMPLATE,
    dayBefore:process.env.PRIYOPET_SQL_APPOINTMENT_REMINDER_TEMPLATE,afterVisit:process.env.PRIYOPET_SQL_APPOINTMENT_FOLLOWUP_TEMPLATE,
    reminderTime:process.env.PRIYOPET_SQL_APPOINTMENT_REMINDER_TIME,followupTime:process.env.PRIYOPET_SQL_APPOINTMENT_FOLLOWUP_TIME});
}

export async function queueAppointmentNotice(tx:Scope,id:string,event:AppointmentNotice) {
  const policy=approvedAppointmentMessaging();
  if(!policy) return;
  const guards=event==='completed'?'completed':'scheduled';
  const firstNotice=event==='completed'?policy.afterVisit:policy[event];
  const firstDue=event==='completed'?
    sql`(((now() AT TIME ZONE 'Asia/Dhaka')::date+2)+${policy.followupTime}::time) AT TIME ZONE 'Asia/Dhaka'`:sql`now()`;
  const extra=event==='completed'?sql``:sql`UNION ALL SELECT 'day-before',${policy.dayBefore},
    (((a.starts_at AT TIME ZONE 'Asia/Dhaka')::date-1)+${policy.reminderTime}::time) AT TIME ZONE 'Asia/Dhaka'`;
  await tx.db.execute(sql`INSERT INTO priyopet_workspace.message_jobs
    (client_id,dedup_key,channel,purpose,template_code,locale,due_at,appointment_id,appointment_revision,appointment_guard)
    SELECT c.id,a.id::text||':'||a.revision::text||':'||notice.kind,${policy.channel},
      CASE WHEN notice.kind IN ('completed','day-before') THEN 'care_reminder' ELSE 'operational' END,
      notice.template,c.locale,notice.due,a.id,a.revision,${guards}
    FROM priyopet_workspace.clinic_appointments a JOIN priyopet_workspace.pets p ON p.id=a.pet_id AND p.archived_at IS NULL
    JOIN priyopet_workspace.clients c ON c.id=p.client_id AND c.archived_at IS NULL
    CROSS JOIN LATERAL (SELECT ${event}::text AS kind,${firstNotice}::text AS template,${firstDue} AS due ${extra}) notice
    WHERE a.id=${id} AND a.status=${guards} AND notice.due>=now()
    AND EXISTS(SELECT 1 FROM priyopet_workspace.message_templates t WHERE t.code=notice.template AND t.channel=${policy.channel}
      AND t.locale=c.locale AND t.approved_at IS NOT NULL AND t.retired_at IS NULL)
    ON CONFLICT(dedup_key) DO NOTHING`);
}

export async function queuePreventiveReminders(tx:Scope, input:z.infer<typeof reminderChoice>) {
  const result=await tx.db.execute(sql`INSERT INTO priyopet_workspace.message_jobs
    (client_id,preventive_id,dedup_key,channel,purpose,template_code,locale,due_at)
   SELECT r.client_id,r.id,r.id || ':' || off.days || ':' || ${input.channel}::text,${input.channel},'care_reminder',
     ${input.template},r.locale,((r.due_on - off.days) + time '09:00') AT TIME ZONE 'Asia/Dhaka'
   FROM priyopet_workspace.current_preventive_due r
   CROSS JOIN (VALUES (7),(1)) off(days)
   WHERE r.due_on IS NOT NULL AND r.due_on - off.days >= (now() AT TIME ZONE 'Asia/Dhaka')::date
   AND EXISTS (SELECT 1 FROM priyopet_workspace.message_templates t WHERE t.code=${input.template} AND t.channel=${input.channel}
     AND t.locale=r.locale AND t.approved_at IS NOT NULL AND t.retired_at IS NULL)
   ON CONFLICT (dedup_key) DO NOTHING RETURNING id`);
  return result.rows.length;
}

export async function reconcileExpiredClaims(tx:Scope) {
  const result=await tx.db.execute(sql`WITH expired AS (
    UPDATE priyopet_workspace.message_jobs SET status='uncertain',claim_until=NULL WHERE status='working' AND claim_until<=now() RETURNING id)
    INSERT INTO priyopet_workspace.message_attempts(job_id,outcome) SELECT id,'uncertain' FROM expired RETURNING id`);
  await tx.db.execute(sql`DELETE FROM priyopet_workspace.document_delivery_payloads p WHERE p.expires_at<=now()
    AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.message_jobs j WHERE j.id=p.job_id AND j.status='working')`);
  await tx.db.execute(sql`DELETE FROM priyopet_workspace.inbound_messages WHERE expires_at<=now()`);
  await tx.db.execute(sql`UPDATE priyopet_workspace.inventory_digest_jobs SET status='uncertain',finished_at=now(),claim_until=NULL
    WHERE status='working' AND claim_until<=now()`);
  return result.rows.length;
}

export async function reconcileProviderDelivery(tx:Scope, channel:string, reference:string) {
  await tx.db.execute(sql`WITH matching AS (
    SELECT j.id,e.status,e.recorded_at FROM priyopet_workspace.provider_delivery_events e
    JOIN priyopet_workspace.message_attempts a ON a.provider_reference=e.provider_reference AND a.outcome='sent'
    JOIN priyopet_workspace.message_jobs j ON j.id=a.job_id AND j.channel=e.channel
    WHERE e.channel=${channel} AND e.provider_reference=${reference}
  ), improved AS (
    UPDATE priyopet_workspace.message_jobs j SET status=CASE
      WHEN EXISTS(SELECT 1 FROM matching m WHERE m.id=j.id AND m.status IN ('delivered','read')) THEN 'confirmed'
      ELSE 'failed' END
    WHERE (j.status='submitted' AND EXISTS(SELECT 1 FROM matching m WHERE m.id=j.id AND m.status IN ('delivered','read','failed')))
       OR (j.status='failed' AND EXISTS(SELECT 1 FROM matching m WHERE m.id=j.id AND m.status IN ('delivered','read')))
    RETURNING j.id,status
  )
  INSERT INTO priyopet_workspace.message_attempts(job_id,outcome,provider_reference)
  SELECT id,status,${reference} FROM improved`);
}

export async function queueCallbackFallbacks(tx:Scope,order:readonly ('email'|'sms')[],delaySeconds:number) {
  if(!order.length)return;
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30915,1)`);
  const choices=sql.join(order.map((channel,index)=>sql`(${channel}::text,${index+1}::integer)`),sql`,`);
  await tx.db.execute(sql`WITH failures AS (
    SELECT j.id,root.id AS root_id,j.fallback_rank,j.client_id,j.template_code,j.locale,j.purpose,
      j.appointment_id,j.appointment_revision,j.appointment_guard,root.preventive_id,
      (SELECT max(e.recorded_at) FROM priyopet_workspace.message_attempts a
       JOIN priyopet_workspace.provider_delivery_events e ON e.channel=j.channel AND e.provider_reference=a.provider_reference
       WHERE a.job_id=j.id AND a.outcome='sent' AND e.status='failed') AS last_failure
    FROM priyopet_workspace.message_jobs j
    JOIN priyopet_workspace.message_jobs root ON root.id=coalesce(j.fallback_root,j.id) AND root.status='failed'
    WHERE j.status='failed' AND root.channel='whatsapp'
      AND root.dedup_key NOT LIKE 'document:%' AND root.dedup_key NOT LIKE 'inbound-reply:%'
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.message_jobs child WHERE child.fallback_root=root.id
        AND (child.fallback_rank>j.fallback_rank OR child.status IN ('queued','working','submitted','confirmed','uncertain')))
  )
  INSERT INTO priyopet_workspace.message_jobs(client_id,dedup_key,channel,purpose,template_code,locale,due_at,
    fallback_root,fallback_rank,appointment_id,appointment_revision,appointment_guard,preventive_id)
  SELECT f.client_id,f.root_id::text||':fallback:'||selected.channel,selected.channel,f.purpose,f.template_code,f.locale,now(),
    f.root_id,selected.rank,f.appointment_id,f.appointment_revision,f.appointment_guard,f.preventive_id
  FROM failures f JOIN priyopet_workspace.clients c ON c.id=f.client_id AND c.archived_at IS NULL
  CROSS JOIN LATERAL (SELECT choice.channel,choice.rank FROM (VALUES ${choices}) choice(channel,rank)
    WHERE choice.rank>f.fallback_rank AND CASE WHEN choice.channel='email' THEN c.email IS NOT NULL ELSE c.phone IS NOT NULL END
    AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.message_jobs used
      WHERE used.fallback_root=f.root_id AND used.channel=choice.channel)
    AND coalesce((SELECT allowed FROM priyopet_workspace.consent_events
      WHERE client_id=f.client_id AND channel=choice.channel AND purpose=f.purpose ORDER BY id DESC LIMIT 1),false)
    AND EXISTS(SELECT 1 FROM priyopet_workspace.message_templates WHERE code=f.template_code AND channel=choice.channel
      AND locale=f.locale AND approved_at IS NOT NULL AND retired_at IS NULL)
    ORDER BY choice.rank LIMIT 1) selected
  WHERE f.last_failure BETWEEN now()-interval '1 day' AND now()-make_interval(secs=>${delaySeconds})
  ORDER BY f.last_failure,f.id LIMIT 100 ON CONFLICT(dedup_key) DO NOTHING`);
}

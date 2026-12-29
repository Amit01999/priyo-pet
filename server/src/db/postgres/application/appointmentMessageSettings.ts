import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { auditWorkspace, label, readWorkspaceRecord, saveWorkspaceRecord, type WorkspaceHandler } from './workspaceSupport.js';

export const noticeKind = z.enum(['booked','moved','day-before','completed']);
export const reminderChoice = z.object({channel:z.enum(['whatsapp','sms','email']),template:label}).strict();
const dhakaTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const scheduled = reminderChoice.extend({time:dhakaTime});
const policy = z.object({
  booked: reminderChoice.nullable(), moved: reminderChoice.nullable(),
  'day-before': scheduled.nullable(), completed: scheduled.nullable(),
}).strict();
export const saveAppointmentMessages = z.object({revision:z.number().int().nonnegative(),value:policy}).strict();
const defaults: z.infer<typeof policy> = {booked:null,moved:null,'day-before':null,completed:null};
const key='appointment_message_policy';
export const appointmentMessagingApproved=()=>process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED==='1';

export function approvedAppointmentMessaging() {
  if(!appointmentMessagingApproved()) return null;
  return process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGE_CHANNEL ? legacyMessagePolicy() : defaults;
}

function legacyMessagePolicy() {
  const env=process.env;
  const channel=env.PRIYOPET_SQL_APPOINTMENT_MESSAGE_CHANNEL;
  return policy.parse({
    booked:{channel,template:env.PRIYOPET_SQL_APPOINTMENT_BOOKED_TEMPLATE},
    moved:{channel,template:env.PRIYOPET_SQL_APPOINTMENT_MOVED_TEMPLATE},
    'day-before':{channel,template:env.PRIYOPET_SQL_APPOINTMENT_REMINDER_TEMPLATE,time:env.PRIYOPET_SQL_APPOINTMENT_REMINDER_TIME},
    completed:{channel,template:env.PRIYOPET_SQL_APPOINTMENT_FOLLOWUP_TEMPLATE,time:env.PRIYOPET_SQL_APPOINTMENT_FOLLOWUP_TIME},
  });
}

async function readSettings(tx:Scope) {
  return readWorkspaceRecord(tx,key,policy,defaults);
}

export async function activeAppointmentMessages(tx:Scope) {
  if(!appointmentMessagingApproved()) return null;
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,31)`);
  const settings=await readSettings(tx);
  if(settings.revision) return settings;
  // Continue serving already commissioned environment-based policies until an administrator saves settings.
  return {revision:0,value:approvedAppointmentMessaging()??defaults};
}

export function mountAppointmentMessageSettings(app:Express,api:string,handle:WorkspaceHandler) {
  const path=api+'/settings/appointment-messages';
  app.get(path,handle(['admin','superadmin'],async({tx})=>{
    const policy=await activeAppointmentMessages(tx)??await readSettings(tx);
    return {...policy,approved:appointmentMessagingApproved()};
  }));
  app.patch(path,handle(['superadmin'],async ctx=>{
    const input=saveAppointmentMessages.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,31)`);
    for(const choice of Object.values(input.value)) {
      if(!choice) continue;
      const {rows}=await ctx.tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.message_templates
        WHERE code=${choice.template} AND channel=${choice.channel} AND approved_at IS NOT NULL AND retired_at IS NULL
        AND locale IN ('bn-BD','en-BD') GROUP BY code HAVING count(DISTINCT locale)=2`);
      if(!rows.length) throw BadRequest('Select a template approved in Bengali and English for the selected channel');
    }
    const current=await readSettings(ctx.tx);
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,input.value);
    await auditWorkspace(ctx,'appointment_message_policy.updated','workspace',undefined,
      {before:{...current.value,revision:current.revision},after:{...saved.value,revision:saved.revision}});
    return {...saved,approved:appointmentMessagingApproved()};
  }));
}

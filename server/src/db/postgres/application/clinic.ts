import type { Express, RequestHandler } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { calendarDate } from '../../../validators/primitives.js';
import { auditWorkspace, clinicians, first, label, notes, pagination, reception, operational, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';
import { mountPrivateFiles, type PrivateFileOptions } from './privateFiles.js';
import { mountPrescriptions } from './prescriptions.js';
import type { DocumentLogoReader } from './documentBranding.js';
import { queueAppointmentNotice } from './communicationQueue.js';

const instant = z.string().datetime({ offset: true }).transform((value) => new Date(value));
const interval = z.object({ startsAt: instant, endsAt: instant });
const doctorId=z.string().regex(/^[\da-f]{24}$/);
const scheduleInput = interval.extend({ doctorId }).strict();
const booking = interval.extend({ scheduleId: uuid, petId: uuid, reason: z.string().trim().max(1000),type:label.optional() }).strict();
type Booking = z.infer<typeof booking>;
const status = z.enum(['requested','scheduled','checked_in','in_consultation','completed','cancelled','no_show']);
const boardRange=z.object({date:calendarDate,to:calendarDate.optional(),doctor:doctorId.optional()});
const withinWeek=(query:z.infer<typeof boardRange>)=>!query.to||
  query.to>=query.date&&Date.parse(query.to)-Date.parse(query.date)<=6*86400000;
export const clinicInputs={
  scheduleQuery:boardRange.strict().refine(withinWeek,'Choose no more than seven days'),
  schedule:scheduleInput,
  queue:boardRange.extend({status:status.optional()}).strict().refine(withinWeek,'Choose no more than seven days'),
  booking,
  reschedule:interval.extend({scheduleId:uuid,revision:z.number().int().nonnegative()}).strict(),
  status:z.object({status:z.enum(['scheduled','checked_in','cancelled','no_show']),revision:z.number().int().nonnegative()}).strict(),
  visit:z.object({symptoms:notes,diagnosis:notes,notes,revision:z.number().int().nonnegative(),finalize:z.boolean().default(false)}).strict(),
  addendum:z.object({body:notes.min(1)}).strict(),
  measurement:z.object({weight:z.string().regex(/^\d{1,4}(\.\d{1,3})?$/).refine(n=>Number(n)>0),
    temperature:z.string().regex(/^\d{1,3}(\.\d{1,3})?$/).refine(n=>Number(n)>0).optional()}).strict(),
  preventive:z.object({category:z.enum(['vaccination','deworming','checkup','follow_up']),label,
    lot:label.optional(),administeredOn:calendarDate.optional(),dueOn:calendarDate.optional(),regimenId:uuid.optional(),note:notes.default('')}).strict()
    .refine(item=>!!(item.administeredOn||item.dueOn)&&(!item.administeredOn||!item.dueOn||item.dueOn>=item.administeredOn),
      'Record an administered date or a valid follow-up date'),
  dueCare:pagination.omit({search:true}).extend({from:calendarDate,to:calendarDate,
    category:z.enum(['vaccination','deworming','checkup','follow_up']).optional()}).strict()
    .refine(p=>p.from<=p.to&&Date.parse(p.to)-Date.parse(p.from)<=90*86400000,'Choose a date range of at most 90 days'),
  dueState:pagination.omit({search:true}).extend({state:z.enum(['upcoming','overdue']).default('upcoming')}).strict(),
  alert:z.object({severity:z.enum(['warning','critical']),category:z.enum(['allergy','behavior','other']).default('other'),
    body:z.string().trim().min(1).max(1500)}).strict(),
};
type AppointmentStatus = z.infer<typeof status>;
const queueRoles = [...reception, ...clinicians, 'manager'] as const;

function checkRange(start: Date, end: Date) {
  if (start >= end) throw BadRequest('The end must follow the start');
}

async function recordStatus(ctx: ActionContext, id: string) {
  await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.appointment_history(appointment_id,actor,status,starts_at,ends_at)
    SELECT id,${ctx.actor},status,starts_at,ends_at FROM priyopet_workspace.clinic_appointments WHERE id=${id}`);
  await auditWorkspace(ctx, 'appointment.updated', 'appointment', id);
}

async function lockSchedule(ctx: ActionContext, data: Pick<Booking,'scheduleId'|'startsAt'|'endsAt'>) {
  checkRange(data.startsAt, data.endsAt);
  const slot = await first<{ doctor_id: string; fits: boolean }>(ctx.tx, sql`
    SELECT s.doctor_id, (s.starts_at <= ${data.startsAt} AND s.ends_at >= ${data.endsAt}
      AND NOT s.blocks && tstzrange(${data.startsAt},${data.endsAt},'[)')) AS fits
    FROM priyopet_workspace.doctor_schedules s JOIN priyopet_identity.accounts a ON a.id=s.doctor_id
    WHERE s.id=${data.scheduleId} AND s.disabled_at IS NULL AND a.active AND a.archived_at IS NULL AND a.staff_role='doctor'
    FOR SHARE OF s,a`, 'Doctor schedule is unavailable');
  if (!slot.fits) throw Conflict('The appointment must fit the selected doctor schedule', 'WORKFLOW_CONFLICT');
  return slot;
}

export async function assignedPet(ctx: ActionContext, id: string) {
  if (ctx.role === 'receptionist') return first(ctx.tx, sql`SELECT id FROM priyopet_workspace.pets WHERE id=${id} AND archived_at IS NULL`);
  return first(ctx.tx, sql`SELECT p.id FROM priyopet_workspace.pets p
    WHERE p.id=${id} AND p.archived_at IS NULL AND EXISTS (SELECT 1 FROM priyopet_workspace.clinic_appointments a
      WHERE a.pet_id=p.id AND a.doctor_id=${ctx.actor} AND a.status IN ('scheduled','checked_in','in_consultation','completed'))`, 'Pet is outside your assigned care');
}

export async function visitForDoctor(ctx: ActionContext, id: string, lock = false) {
  return first<{ id: string; appointment_id: string; pet_id: string; revision: number; finalized_at: Date | null }>(
    ctx.tx, sql`SELECT v.id,v.appointment_id,v.revision,v.finalized_at,a.pet_id FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
      WHERE v.id=${id} AND v.doctor_id=${ctx.actor} ${lock ? sql`FOR UPDATE OF v` : sql``}`,
    'Visit is outside your assigned care',
  );
}

export function mountClinic(app: Express, api: string, handle: WorkspaceHandler, fileGate: RequestHandler, privateFiles?: PrivateFileOptions,documentLogo?:DocumentLogoReader) {
  app.get(api+'/preventive/due',handle([...queueRoles,...operational],async({tx,req,role,actor})=>{
    if(req.query.state!==undefined||(!req.query.from&&!req.query.to&&role!=='doctor'&&role!=='receptionist')){
      if(role==='doctor'||role==='receptionist')throw Forbidden('Choose an assigned-care date range');
      const page=clinicInputs.dueState.parse(req.query);
      return (await tx.db.execute(sql`SELECT id,category,label,due_on,pet FROM priyopet_workspace.current_preventive_due
        WHERE ${page.state==='overdue'?sql`due_on<(now() AT TIME ZONE 'Asia/Dhaka')::date`:
          sql`due_on BETWEEN (now() AT TIME ZONE 'Asia/Dhaka')::date AND (now() AT TIME ZONE 'Asia/Dhaka')::date+7`}
        ORDER BY due_on,id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
    }
    if(role==='admin'||role==='superadmin')throw Forbidden('Use the operational care list');
    const filter=clinicInputs.dueCare.parse(req.query);
    return (await tx.db.execute(sql`SELECT id,category,due_on,pet_id,pet,client_id,client,
      ${role==='doctor'?sql`label,visit_id`:sql`NULL::text AS label,NULL::uuid AS visit_id`}
      FROM priyopet_workspace.current_preventive_due
      WHERE due_on BETWEEN ${filter.from}::date AND ${filter.to}::date
      ${filter.category?sql`AND category=${filter.category}`:sql``}
      ${role==='doctor'?sql`AND doctor_id=${actor}`:role==='receptionist'?sql`AND intake_staff=${actor}`:sql``}
      ORDER BY due_on,id LIMIT ${filter.limit} OFFSET ${(filter.page-1)*filter.limit}`)).rows;
  }));
  app.get(api + '/schedules', handle([...queueRoles,...operational], async ({ tx, actor, role, req }) => {
    const {date:day,to=day,doctor}=clinicInputs.scheduleQuery.parse(req.query);
    return (await tx.db.execute(sql`SELECT s.id,s.starts_at,s.ends_at,a.name AS doctor,
      coalesce((SELECT json_agg(json_build_object('starts_at',lower(span),'ends_at',upper(span)))
        FROM unnest(s.blocks) span),'[]') AS blocks FROM priyopet_workspace.doctor_schedules s
      JOIN priyopet_identity.accounts a ON a.id=s.doctor_id
      WHERE s.disabled_at IS NULL AND a.active AND s.starts_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'
      AND s.ends_at > ${day}::date::timestamp AT TIME ZONE 'Asia/Dhaka'
      ${role === 'doctor' ? sql`AND s.doctor_id=${actor}` : sql``} ${doctor?sql`AND a.public_id=${doctor}`:sql``}
      ORDER BY s.starts_at,s.id`)).rows;
  }));
  app.get(api + '/doctors', handle([...operational,...reception], async ({ tx }) =>
    (await tx.db.execute(sql`SELECT public_id AS id,name FROM priyopet_identity.accounts WHERE staff_role='doctor' AND active
      AND archived_at IS NULL ORDER BY name,public_id`)).rows));
  app.get(api + '/schedule-overview', handle(operational, async ({tx}) =>
    (await tx.db.execute(sql`SELECT b.id,b.starts_at,b.status,d.name AS doctor FROM priyopet_workspace.clinic_appointments b
      JOIN priyopet_identity.accounts d ON d.id=b.doctor_id
      WHERE b.starts_at>=now() AND b.starts_at<now()+interval '7 days' AND b.status='scheduled'
      ORDER BY b.starts_at,b.id LIMIT 8`)).rows));
  app.post(api + '/schedules', handle(operational, async (ctx) => {
    const data = clinicInputs.schedule.parse(ctx.req.body);
    checkRange(data.startsAt, data.endsAt);
    const doctor = await first<{ id: string }>(ctx.tx, sql`SELECT id FROM priyopet_identity.accounts
      WHERE realm='staff' AND staff_role='doctor' AND public_id=${data.doctorId} AND active AND archived_at IS NULL FOR SHARE`);
    const result = await first<{ id: string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.doctor_schedules(doctor_id,starts_at,ends_at,created_by)
      VALUES (${doctor.id},${data.startsAt},${data.endsAt},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'schedule.created','schedule',result.id);
    return result;
  }, 201));
  app.delete(api + '/schedules/:id', handle(operational, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    await first(ctx.tx, sql`SELECT id FROM priyopet_workspace.doctor_schedules WHERE id=${id} AND disabled_at IS NULL FOR UPDATE`);
    const conflict = await first<{ occupied: boolean }>(ctx.tx, sql`SELECT EXISTS (SELECT 1 FROM priyopet_workspace.clinic_appointments
      WHERE schedule_id=${id} AND status IN ('requested','scheduled','checked_in','in_consultation')) AS occupied`);
    if (conflict.occupied) throw Conflict('Reschedule the active appointments before closing this schedule', 'WORKFLOW_CONFLICT');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.doctor_schedules SET disabled_at=now() WHERE id=${id}`);
    await auditWorkspace(ctx,'schedule.closed','schedule',id);
    return { id };
  }));

  app.get(api + '/appointments', handle(queueRoles, async ({ tx, actor, role, req }) => {
    const {date:day,to=day,status:filter,doctor}=clinicInputs.queue.parse(req.query);
    return (await tx.db.execute(sql`SELECT b.id,b.schedule_id,b.pet_id,b.starts_at,b.ends_at,b.revision,b.status,b.appointment_type,b.reason,
      p.name AS pet,c.name AS client,d.name AS doctor,
      (SELECT v.id FROM priyopet_workspace.visits v WHERE v.appointment_id=b.id AND v.doctor_id=${actor}) AS visit_id
      FROM priyopet_workspace.clinic_appointments b JOIN priyopet_workspace.pets p ON p.id=b.pet_id
      JOIN priyopet_workspace.clients c ON c.id=p.client_id JOIN priyopet_identity.accounts d ON d.id=b.doctor_id
      WHERE b.starts_at >= ${day}::date::timestamp AT TIME ZONE 'Asia/Dhaka'
      AND b.starts_at < (${to}::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka'
      ${role === 'doctor' ? sql`AND b.doctor_id=${actor}` : sql``}
      ${filter ? sql`AND b.status=${filter}` : sql``} ${doctor ? sql`AND d.public_id=${doctor}` : sql``} ORDER BY b.starts_at,b.id`)).rows;
  }));
  app.get(api + '/clients/:id/appointments', handle([...reception,'manager'], async ({ tx, req, role }) => {
    const id=uuid.parse(req.params.id);
    const {page,limit}=pagination.omit({search:true}).strict().parse(req.query);
    const restriction=await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.role_restrictions WHERE role=${role} AND area='registry'`);
    if(restriction.rows.length)throw Forbidden('This workspace area is restricted for your role');
    await first(tx,sql`SELECT id FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL`);
    return (await tx.db.execute(sql`SELECT b.id,b.starts_at,b.status,p.name AS pet,d.name AS doctor
      FROM priyopet_workspace.clinic_appointments b
      JOIN priyopet_workspace.pets p ON p.id=b.pet_id
      JOIN priyopet_identity.accounts d ON d.id=b.doctor_id
      WHERE p.client_id=${id}
      ORDER BY b.starts_at DESC,b.id DESC LIMIT ${limit} OFFSET ${(page-1)*limit}`)).rows;
  }));
  app.post(api + '/appointments', handle(reception, async (ctx) => {
    const input = clinicInputs.booking.parse(ctx.req.body);
    const s = await lockSchedule(ctx, input);
    await assignedPet(ctx, input.petId);
    const result = await first<{ id: string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.clinic_appointments
      (schedule_id,doctor_id,pet_id,starts_at,ends_at,reason,appointment_type,created_by)
      VALUES (${input.scheduleId},${s.doctor_id},${input.petId},${input.startsAt},${input.endsAt},${input.reason},${input.type??null},${ctx.actor}) RETURNING id`);
    await recordStatus(ctx, result.id);
    await queueAppointmentNotice(ctx.tx,result.id,'booked');
    return result;
  }, 201));
  app.patch(api + '/appointments/:id/reschedule', handle(reception, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const input = clinicInputs.reschedule.parse(ctx.req.body);
    const s = await lockSchedule(ctx, input);
    const prior = await first<{ status: AppointmentStatus; revision: number }>(ctx.tx,
      sql`SELECT status,revision FROM priyopet_workspace.clinic_appointments WHERE id=${id} FOR UPDATE`);
    if (prior.revision !== input.revision || prior.status !== 'scheduled') throw Conflict('Only a current scheduled booking can be rescheduled', 'WORKFLOW_CONFLICT');
    const result = await first(ctx.tx, sql`UPDATE priyopet_workspace.clinic_appointments SET starts_at=${input.startsAt},ends_at=${input.endsAt},
      doctor_id=${s.doctor_id},schedule_id=${input.scheduleId},revision=revision+1 WHERE id=${id} RETURNING id,revision`);
    await recordStatus(ctx, id);
    await queueAppointmentNotice(ctx.tx,id,'moved');
    return result;
  }));
  app.patch(api + '/appointments/:id/status', handle(reception, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const input = clinicInputs.status.parse(ctx.req.body);
    const prior = await first<{ status: AppointmentStatus; revision: number }>(ctx.tx,
      sql`SELECT status,revision FROM priyopet_workspace.clinic_appointments WHERE id=${id} FOR UPDATE`);
    if (prior.revision !== input.revision || !(
      (prior.status==='requested' && ['scheduled','cancelled'].includes(input.status)) ||
      (prior.status==='scheduled' && input.status!=='scheduled') ||
      (prior.status==='checked_in' && input.status==='cancelled')))
      throw Conflict('The appointment cannot change to this status', 'WORKFLOW_CONFLICT');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.clinic_appointments SET status=${input.status},revision=revision+1,
      confirmed_at=CASE WHEN status='requested' AND ${input.status}='scheduled' THEN now() ELSE confirmed_at END WHERE id=${id}`);
    await recordStatus(ctx,id);
    if(input.status==='scheduled')await queueAppointmentNotice(ctx.tx,id,'booked');
    return { id, status: input.status };
  }));
  app.post(api + '/appointments/:id/visit', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const appointment = await first<{ status: AppointmentStatus }>(ctx.tx, sql`SELECT status FROM priyopet_workspace.clinic_appointments
      WHERE id=${id} AND doctor_id=${ctx.actor} FOR UPDATE`);
    if (appointment.status === 'in_consultation') return first(ctx.tx, sql`SELECT id FROM priyopet_workspace.visits WHERE appointment_id=${id}`);
    if (appointment.status !== 'checked_in') throw Conflict('Check the appointment in before starting the visit', 'WORKFLOW_CONFLICT');
    const visit = await first<{ id: string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.visits(appointment_id,doctor_id)
      VALUES (${id},${ctx.actor}) RETURNING id`);
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.clinic_appointments SET status='in_consultation',revision=revision+1 WHERE id=${id}`);
    await recordStatus(ctx,id);
    return visit;
  }, 201));
  app.get(api+'/visits/:id/history',handle(clinicians,async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const {page,limit}=pagination.omit({search:true}).strict().parse(ctx.req.query);
    const {pet_id:petId}=await visitForDoctor(ctx,id);
    const {rows}=await ctx.tx.db.execute(sql`SELECT v.id,v.finalized_at,v.diagnosis,a.appointment_type,
      (SELECT count(*)::int FROM priyopet_workspace.prescriptions r WHERE r.visit_id=v.id AND r.issued_at IS NOT NULL) AS prescriptions,
      (SELECT count(*)::int FROM priyopet_workspace.private_files f WHERE f.visit_id=v.id AND f.removed_at IS NULL) AS files
      FROM priyopet_workspace.visits v JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
      WHERE v.doctor_id=${ctx.actor} AND a.pet_id=${petId} AND v.finalized_at IS NOT NULL
      ORDER BY v.finalized_at DESC,v.id LIMIT ${limit} OFFSET ${(page-1)*limit}`);
    await auditWorkspace(ctx,'visit.history_viewed','visit',id);
    return rows;
  }));
  app.get(api + '/visits/:id', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const { pet_id: petId } = await visitForDoctor(ctx,id);
    const visit = await first(ctx.tx, sql`SELECT v.id,v.appointment_id,v.symptoms,v.diagnosis,v.notes,v.revision,v.finalized_at,v.created_at,
      p.id AS pet_id,p.name AS pet,p.species,p.breed,p.birth_date,p.color,p.intake_warning,c.name AS guardian,a.reason FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id JOIN priyopet_workspace.clients c ON c.id=p.client_id WHERE v.id=${id}`);
    const entries = await ctx.tx.db.execute(sql`SELECT category,label,lot_reference,administered_on,due_on,note
      FROM priyopet_workspace.preventive_records WHERE visit_id=${id} ORDER BY created_at`);
    const preventiveHistory=await ctx.tx.db.execute(sql`SELECT r.id,r.category,r.label,r.lot_reference,r.administered_on,r.due_on,
      r.note,d.name AS recorded_by FROM priyopet_workspace.preventive_records r
      JOIN priyopet_workspace.visits previous ON previous.id=r.visit_id
      JOIN priyopet_workspace.clinic_appointments appointment ON appointment.id=previous.appointment_id
      JOIN priyopet_identity.accounts d ON d.id=r.recorded_by
      WHERE appointment.pet_id=${petId} AND previous.doctor_id=${ctx.actor}
        AND (previous.id=${id} OR previous.finalized_at IS NOT NULL)
      ORDER BY coalesce(r.administered_on,r.due_on) DESC NULLS LAST,r.id LIMIT 80`);
    const timeline = await ctx.tx.db.execute(sql`SELECT m.id,m.weight_kg,m.temperature_c,m.measured_at,(m.visit_id=${id}) AS current_visit
      FROM priyopet_workspace.measurements m WHERE m.pet_id=${petId} ORDER BY m.measured_at DESC,m.id LIMIT 40`);
    const addenda = await ctx.tx.db.execute(sql`SELECT body,occurred_at FROM priyopet_workspace.visit_notes WHERE visit_id=${id} ORDER BY id`);
    const history = await ctx.tx.db.execute(sql`SELECT v.id,v.finalized_at,v.diagnosis FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
      WHERE v.doctor_id=${ctx.actor} AND a.pet_id=${petId} AND v.finalized_at IS NOT NULL ORDER BY v.finalized_at DESC LIMIT 40`);
    await auditWorkspace(ctx,'visit.viewed','visit',id);
    return {visit,preventive:entries.rows,preventiveHistory:preventiveHistory.rows,weights:timeline.rows,addenda:addenda.rows,history:history.rows};
  }));
  app.patch(api + '/visits/:id', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const input = clinicInputs.visit.parse(ctx.req.body);
    const visit = await visitForDoctor(ctx,id,true);
    if (visit.finalized_at || visit.revision !== input.revision) throw Conflict('Visit was edited or finalized', 'WORKFLOW_CONFLICT');
    if (input.finalize && !input.diagnosis && !input.notes) throw BadRequest('Enter clinical notes before finalizing');
    const row = await first(ctx.tx, sql`UPDATE priyopet_workspace.visits
      SET symptoms=${input.symptoms},diagnosis=${input.diagnosis},notes=${input.notes},
      revision=revision+1,finalized_at=CASE WHEN ${input.finalize} THEN now() ELSE NULL END WHERE id=${id} RETURNING id,revision,finalized_at`);
    if (input.finalize) {
      await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.clinic_appointments SET status='completed',revision=revision+1 WHERE id=${visit.appointment_id}`);
      await recordStatus(ctx,visit.appointment_id);
      await queueAppointmentNotice(ctx.tx,visit.appointment_id,'completed');
    }
    await auditWorkspace(ctx,input.finalize ? 'visit.finalized' : 'visit.updated','visit',id);
    return row;
  }));
  app.post(api + '/visits/:id/addenda', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const line = clinicInputs.addendum.parse(ctx.req.body);
    const visit = await visitForDoctor(ctx,id,true);
    if (!visit.finalized_at) throw Conflict('Finalize the visit before adding an addendum', 'WORKFLOW_CONFLICT');
    const row = await first(ctx.tx, sql`INSERT INTO priyopet_workspace.visit_notes(visit_id,author_id,body)
      VALUES (${id},${ctx.actor},${line.body}) RETURNING id::text,occurred_at`);
    await auditWorkspace(ctx,'visit.addendum','visit',id);
    return row;
  },201));
  app.post(api + '/visits/:id/measurements', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const data = clinicInputs.measurement.parse(ctx.req.body);
    const visit = await visitForDoctor(ctx,id,true);
    if (visit.finalized_at) throw Conflict('Record this measurement in the next active visit', 'WORKFLOW_CONFLICT');
    const row = await first(ctx.tx, sql`INSERT INTO priyopet_workspace.measurements(pet_id,visit_id,weight_kg,temperature_c,recorded_by)
      VALUES (${visit.pet_id},${id},${data.weight},${data.temperature??null},${ctx.actor}) RETURNING id,weight_kg,temperature_c,measured_at`);
    await auditWorkspace(ctx,'measurement.recorded','visit',id);
    return row;
  },201));
  app.post(api + '/visits/:id/preventive', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const data = clinicInputs.preventive.parse(ctx.req.body);
    const visit = await visitForDoctor(ctx,id,true);
    if (visit.finalized_at) throw Conflict('Use an active visit to record preventive care', 'WORKFLOW_CONFLICT');
    let dueOn=data.dueOn;
    let snapshot:string|null=null;
    if(data.regimenId) {
      if(process.env.PRIYOPET_SQL_REGIMEN_POLICY_APPROVED!=='1') throw Forbidden('Preventive schedule policy is awaiting clinical approval');
      if(!data.administeredOn || data.dueOn) throw BadRequest('Use an administered date and let the selected regimen supply its due date');
      const result=await first<{due_on:string;interval_snapshot:string}>(ctx.tx,sql`
        SELECT to_char(${data.administeredOn}::date + make_interval(days=>CASE WHEN interval_unit='day' THEN interval_count ELSE 0 END,
          months=>CASE WHEN interval_unit='month' THEN interval_count ELSE 0 END),'YYYY-MM-DD') AS due_on,
          interval_count || ':' || interval_unit AS interval_snapshot FROM priyopet_workspace.preventive_regimens
        WHERE id=${data.regimenId} AND category=${data.category}`);
      dueOn=result.due_on;
      snapshot=result.interval_snapshot;
    }
    const row = await first(ctx.tx, sql`INSERT INTO priyopet_workspace.preventive_records(visit_id,category,label,lot_reference,
      administered_on,due_on,note,recorded_by,regimen_id,interval_snapshot) VALUES (${id},${data.category},${data.label},${data.lot ?? null},
      ${data.administeredOn ?? null},${dueOn ?? null},${data.note},${ctx.actor},${data.regimenId ?? null},${snapshot}) RETURNING id,due_on`);
    await auditWorkspace(ctx,'preventive.recorded','visit',id);
    return row;
  },201));
  app.get(api + '/pets/:id/alerts', handle([...clinicians,...reception], async (ctx) => {
    const id=uuid.parse(ctx.req.params.id);
    await assignedPet(ctx,id);
    return (await ctx.tx.db.execute(sql`SELECT id,severity,${ctx.role==='doctor'?
      sql`category,body,resolved_at`:sql`CASE WHEN category='behavior' THEN category ELSE 'other' END AS category,NULL::text AS body,NULL::timestamptz AS resolved_at`},created_at
      FROM priyopet_workspace.pet_alerts WHERE pet_id=${id}
      ${ctx.role==='doctor'?sql``:sql`AND resolved_at IS NULL AND severity='critical'`}
      ORDER BY resolved_at NULLS FIRST,created_at DESC,id LIMIT 100`)).rows;
  }));
  app.post(api + '/pets/:id/alerts', handle(clinicians, async (ctx) => {
    if(process.env.PRIYOPET_SQL_ALERT_POLICY_APPROVED!=='1') throw Forbidden('Clinical alert policy is awaiting approval');
    const id=uuid.parse(ctx.req.params.id);
    const data=clinicInputs.alert.parse(ctx.req.body);
    await assignedPet(ctx,id);
    const severity=data.category==='other'?data.severity:'critical';
    const item=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.pet_alerts(pet_id,severity,category,body,created_by)
      VALUES (${id},${severity},${data.category},${data.body},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'pet_alert.created','pet',id);
    return item;
  },201));
  app.delete(api + '/alerts/:id', handle(clinicians, async (ctx) => {
    if(process.env.PRIYOPET_SQL_ALERT_POLICY_APPROVED!=='1') throw Forbidden('Clinical alert policy is awaiting approval');
    const id=uuid.parse(ctx.req.params.id);
    const row=await first<{pet_id:string;resolved_at:Date|null}>(ctx.tx,sql`SELECT pet_id,resolved_at FROM priyopet_workspace.pet_alerts
      WHERE id=${id} FOR UPDATE`);
    await assignedPet(ctx,row.pet_id);
    if (!row.resolved_at) {
      await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.pet_alerts SET resolved_at=now(),resolved_by=${ctx.actor} WHERE id=${id}`);
      await auditWorkspace(ctx,'pet_alert.resolved','pet',row.pet_id);
    }
    return { id };
  }));

  mountPrivateFiles(app,api,handle,fileGate,privateFiles);
  mountPrescriptions(app,api,handle,documentLogo);
}

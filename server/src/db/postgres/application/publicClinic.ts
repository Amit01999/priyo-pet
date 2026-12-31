import type {Express} from 'express';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {BadRequest,Conflict} from '../../../errors/httpErrors.js';
import {calendarDate} from '../../../validators/primitives.js';
import {postgresErrorCode} from '../errors.js';
import {accountFor,type CommerceRepository,type CommerceSession,type Scope} from '../commerce/repository.js';
import {auditWorkspace,first,operational,uuid,type WorkspaceHandler} from './workspaceSupport.js';
import {publicEditorialContent} from './editorialContent.js';

const doctor=z.string().regex(/^[a-f0-9]{24}$/);
const revision=z.number().int().nonnegative();
const offering=z.object({service:uuid,minutes:z.number().int().min(1).max(1440)}).strict();
const publication=z.object({published:z.boolean(),bio:z.string().trim().max(600),revision,
  services:z.array(offering).max(200)}).strict();
const selection=z.object({doctor,service:uuid,date:calendarDate}).strict();
const request=selection.extend({pet:uuid,requestId:uuid,start:z.string().datetime(),
  minutes:offering.shape.minutes,fee:z.string().regex(/^\d{1,16}$/)}).strict();
const blockChange=z.object({start:z.string().datetime({offset:true}),end:z.string().datetime({offset:true}),block:z.boolean()}).strict();
const availability=selection.extend({days:z.enum(['1','7']).default('1')});
export const webClinicInputs={publication,availability,request,blockChange};
const unavailable=()=>Conflict('Availability or fees changed. Please choose a time again.','WORKFLOW_CONFLICT');
const active=sql`a.realm='staff' AND a.staff_role='doctor' AND a.active AND a.archived_at IS NULL`;
const practice=sql`FROM priyopet_identity.accounts a
  JOIN priyopet_workspace.doctor_profiles p ON p.account_id=a.id AND p.published
  JOIN priyopet_workspace.web_services w ON w.doctor_id=a.id
  JOIN priyopet_workspace.service_catalogue v ON v.id=w.service_id AND v.active`;

export async function directory(tx:Scope){
  const {rows}=await tx.db.execute<{id:string}>(sql`SELECT a.public_id AS id,a.name,p.specialty,p.public_bio AS bio,
    coalesce(json_agg(json_build_object('id',v.id,'label',v.label,'fee',v.price_minor::text,'minutes',w.minutes)
      ORDER BY v.label,v.id) FILTER (WHERE v.id IS NOT NULL),'[]') AS services
    FROM priyopet_identity.accounts a JOIN priyopet_workspace.doctor_profiles p ON p.account_id=a.id AND p.published
    LEFT JOIN priyopet_workspace.web_services w ON w.doctor_id=a.id
    LEFT JOIN priyopet_workspace.service_catalogue v ON v.id=w.service_id AND v.active
    WHERE ${active} GROUP BY a.id,p.account_id ORDER BY a.name,a.public_id`);
  const {placements}=await publicEditorialContent(tx);
  return rows.map(profile=>({...profile,image:placements.find(item=>item.kind==='doctor'&&item.id===profile.id)?.image}));
}

// Generate one Dhaka day or a bounded week, aligned to each shift's start. The same
// statement runs after locking the shift on submission. GiST arbitrates races.
export async function slots(tx:Scope,query:unknown) {
  const q=availability.parse(query);
  const days=Number(q.days);
  const {rows}=await tx.db.execute<{start:Date}>(sql`WITH windows AS (
    SELECT s.id,s.starts_at,s.ends_at,s.blocks,a.id doctor_id,make_interval(mins=>w.minutes) step,
      ${q.date}::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS day
    ${practice} JOIN priyopet_workspace.doctor_schedules s ON s.doctor_id=a.id AND s.disabled_at IS NULL
    WHERE ${active} AND a.public_id=${q.doctor} AND v.id=${q.service}
      AND s.ends_at>now() AND s.ends_at>${q.date}::date::timestamp AT TIME ZONE 'Asia/Dhaka'
      AND s.starts_at<(${q.date}::date+${days}::int)::timestamp AT TIME ZONE 'Asia/Dhaka')
    SELECT t AS start FROM windows s CROSS JOIN LATERAL generate_series(
      s.starts_at+greatest(0,ceil(extract(epoch FROM s.day-s.starts_at)/extract(epoch FROM step)))::int*step,
      least(s.ends_at-step,s.day+${days}::int*interval '24 hours'),step) t
    WHERE t>now() AND t<s.day+${days}::int*interval '24 hours' AND NOT s.blocks && tstzrange(t,t+step,'[)')
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clinic_appointments b
        WHERE b.doctor_id=s.doctor_id AND b.status NOT IN ('cancelled','no_show')
          AND tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(t,t+step,'[)'))
    ORDER BY t`);
  return rows.map(r=>new Date(r.start));
}

export async function mine(tx:Scope,owner:CommerceSession){
  const pets=await tx.db.execute(sql`SELECT p.id,p.name,p.species FROM priyopet_workspace.pets p
    JOIN priyopet_workspace.clients c ON c.id=p.client_id WHERE c.linked_customer=${owner.accountId}
    AND c.archived_at IS NULL AND p.archived_at IS NULL ORDER BY p.name,p.id`);
  const bookings=await tx.db.execute(sql`SELECT b.id,b.starts_at,b.ends_at,b.status,p.name AS pet,
    b.appointment_type AS service,b.web_fee_minor::text AS fee,a.name AS doctor
    FROM priyopet_workspace.clinic_appointments b JOIN priyopet_workspace.pets p ON p.id=b.pet_id
    JOIN priyopet_workspace.clients c ON c.id=p.client_id JOIN priyopet_identity.accounts a ON a.id=b.doctor_id
    WHERE c.linked_customer=${owner.accountId} AND c.archived_at IS NULL AND b.created_by=${owner.accountId}
    AND b.web_request IS NOT NULL ORDER BY b.starts_at DESC,b.id`);
  return {pets:pets.rows,bookings:bookings.rows};
}

export async function requestVisit(repo:CommerceRepository,owner:CommerceSession,body:unknown){
  const input=request.parse(body);
  const at=new Date(input.start);
  try{
    return await repo.transact(async tx=>{
      const customer=await accountFor(tx,owner,'customer',true);
      await first(tx,sql`SELECT p.id FROM priyopet_workspace.pets p JOIN priyopet_workspace.clients c ON c.id=p.client_id
        WHERE p.id=${input.pet} AND c.linked_customer=${customer.id} AND p.archived_at IS NULL AND c.archived_at IS NULL FOR SHARE OF p,c`);
      const existing=await tx.db.execute(sql`SELECT b.id,b.status,b.pet_id,b.web_service_id,b.starts_at,a.public_id
        FROM priyopet_workspace.clinic_appointments b JOIN priyopet_identity.accounts a ON a.id=b.doctor_id
        WHERE b.created_by=${customer.id} AND b.web_request=${input.requestId}`);
      const prior=existing.rows[0];
      if(prior){
        if(prior.pet_id!==input.pet||prior.web_service_id!==input.service||prior.public_id!==input.doctor||new Date(String(prior.starts_at)).getTime()!==+at)throw unavailable();
        return {id:prior.id,status:prior.status};
      }
      const lock=await tx.db.execute(sql`SELECT a.id AS doctor,s.id AS shift,v.label
        ${practice} JOIN priyopet_workspace.doctor_schedules s ON s.doctor_id=a.id
        WHERE ${active} AND a.public_id=${input.doctor} AND v.id=${input.service}
        AND w.minutes=${input.minutes} AND v.price_minor=${input.fee} AND s.disabled_at IS NULL
        AND s.starts_at<=${at} AND s.ends_at>${at} FOR SHARE OF a,s,p,v,w`);
      const target=lock.rows[0];
      if(!target||!(await slots(tx,{doctor:input.doctor,service:input.service,date:input.date})).some(t=>+t===+at))throw unavailable();
      const row=await first<{id:string;status:string}>(tx,sql`INSERT INTO priyopet_workspace.clinic_appointments
        (schedule_id,doctor_id,pet_id,starts_at,ends_at,status,reason,appointment_type,created_by,web_service_id,web_fee_minor,web_request)
        VALUES(${target.shift},${target.doctor},${input.pet},${at},${new Date(+at+input.minutes*60000)},'requested','',
          ${target.label},${customer.id},${input.service},${input.fee},${input.requestId}) RETURNING id,status`);
      await tx.db.execute(sql`INSERT INTO priyopet_workspace.appointment_history(appointment_id,actor,status,starts_at,ends_at)
        SELECT id,created_by,status,starts_at,ends_at FROM priyopet_workspace.clinic_appointments WHERE id=${row.id}`);
      return row;
    });
  }catch(error){
    if(['23P01','23505','40001','40P01'].includes(postgresErrorCode((error as {cause?:unknown}).cause??error)??''))throw unavailable();
    throw error;
  }
}

export function mountPublication(app:Express,api:string,handle:WorkspaceHandler){
  const path=api+'/settings/public-clinic';
  const admins=['admin','superadmin'] as const;
  app.get(path,handle(admins,async({tx})=>{
    const doctors=await tx.db.execute(sql`SELECT a.public_id AS id,a.name,p.specialty,p.published,
      p.public_bio AS bio,p.publication_revision AS revision,
      coalesce(json_agg(json_build_object('service',w.service_id,'minutes',w.minutes))
      FILTER (WHERE w.service_id IS NOT NULL),'[]') AS services
      FROM priyopet_identity.accounts a LEFT JOIN priyopet_workspace.doctor_profiles p ON p.account_id=a.id
      LEFT JOIN priyopet_workspace.web_services w ON w.doctor_id=a.id WHERE ${active}
      GROUP BY a.id,p.account_id ORDER BY a.name`);
    const services=await tx.db.execute(sql`SELECT id,label,active,price_minor::text AS fee FROM priyopet_workspace.service_catalogue ORDER BY label`);
    return {doctors:doctors.rows,services:services.rows};
  }));
  app.patch(path+'/:id',handle(admins,async ctx=>{
    const input=publication.parse(ctx.req.body);
    const id=doctor.parse(ctx.req.params.id);
    const updated=await ctx.tx.db.execute<{account_id:string}>(sql`UPDATE priyopet_workspace.doctor_profiles p
      SET published=${input.published},public_bio=${input.bio},publication_revision=publication_revision+1,
        updated_at=now(),updated_by=${ctx.actor} FROM priyopet_identity.accounts a
      WHERE a.id=p.account_id AND ${active} AND a.public_id=${id} AND p.publication_revision=${input.revision}
      RETURNING p.account_id`);
    const target=updated.rows[0]?.account_id;
    if(!target)throw unavailable();
    await ctx.tx.db.execute(sql`DELETE FROM priyopet_workspace.web_services WHERE doctor_id=${target}`);
    for(const item of input.services){
      const insert=await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.web_services(doctor_id,service_id,minutes)
        SELECT ${target},id,${item.minutes} FROM priyopet_workspace.service_catalogue WHERE id=${item.service} RETURNING service_id`);
      if(!insert.rows.length)throw BadRequest('Unknown service');
    }
    await auditWorkspace(ctx,'clinic.publication','doctor',target,{after:{published:input.published,services:input.services}});
    return {id};
  }));
  app.patch(api+'/schedules/:id/blocks',handle(operational,async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const input=blockChange.parse(ctx.req.body);
    if(Date.parse(input.start)>=Date.parse(input.end))throw BadRequest('Invalid break');
    const range=sql`tstzrange(${input.start}::timestamptz,${input.end}::timestamptz,'[)')`;
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.doctor_schedules WHERE id=${id} AND disabled_at IS NULL
      AND tstzrange(starts_at,ends_at,'[)') @> ${range} FOR UPDATE`);
    const result=await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.doctor_schedules
      SET blocks=blocks ${input.block?sql`+`:sql`-`} tstzmultirange(${range}) WHERE id=${id} AND NOT EXISTS
      (SELECT 1 FROM priyopet_workspace.clinic_appointments WHERE schedule_id=${id} AND status NOT IN ('cancelled','no_show')
        AND tstzrange(starts_at,ends_at,'[)') && ${range}) RETURNING id`);
    if(!result.rows.length)throw unavailable();
    await auditWorkspace(ctx,'schedule.block_changed','schedule',id,{after:input});
    return {id};
  }));
}

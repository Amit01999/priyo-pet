import type { Express } from 'express';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { calendarDate } from '../../../validators/primitives.js';
import { visitForDoctor } from './clinic.js';
import { auditWorkspace, clinicians, first, label, pagination, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const decimal=z.string().regex(/^\d{1,10}(\.\d{1,6})?$/).refine(v=>Number(v)>0);
const kilograms=z.string().regex(/^\d{1,5}(\.\d{1,3})?$/).refine(v=>Number(v)>0);
const policy=()=>process.env.PRIYOPET_SQL_DOSE_POLICY_APPROVED==='1';

export function mountClinicalReview(app:Express,api:string,handle:WorkspaceHandler){
  app.get(api+'/prescribing/alternatives',handle(clinicians,async({tx,req})=>{
    const generic=label.parse(req.query.generic);
    const {limit,page}=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT m.id,m.name,m.generic_name,m.strength,m.base_unit,
      COALESCE(sum(l.on_hand),0)::text AS available FROM priyopet_workspace.medicines m
      JOIN priyopet_workspace.stock_lots l ON l.medicine_id=m.id AND l.state='sellable' AND l.on_hand>0
        AND l.expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date
      WHERE m.archived_at IS NULL AND lower(btrim(m.generic_name))=lower(${generic})
      GROUP BY m.id ORDER BY m.name,m.id LIMIT ${limit} OFFSET ${(page-1)*limit}`)).rows;
  }));
  app.get(api+'/prescribing/rules',handle(clinicians,async({tx,req})=>{
    const {page,limit}=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT r.id,r.species,r.version,r.protocol,m.name,m.strength,
      r.proposed_at,d.approved,d.decided_at FROM priyopet_workspace.clinical_dose_rules r
      JOIN priyopet_workspace.medicines m ON m.id=r.medicine_id
      LEFT JOIN priyopet_workspace.clinical_dose_rule_decisions d ON d.rule_id=r.id
      WHERE m.archived_at IS NULL ORDER BY r.proposed_at DESC,r.id LIMIT ${limit} OFFSET ${(page-1)*limit}`)).rows;
  }));
  app.post(api+'/prescribing/rules',handle(clinicians,async(ctx)=>{
    const data=z.object({medicineId:uuid,species:label,protocol:z.string().trim().min(3).max(1200),
      rate:decimal,minWeight:kilograms,maxWeight:kilograms,maxAmount:decimal}).strict().parse(ctx.req.body);
    if(Number(data.minWeight)>Number(data.maxWeight)) throw BadRequest('Weight limits are reversed');
    const {tx,actor}=ctx;
    await first(tx,sql`SELECT account_id FROM priyopet_workspace.doctor_profiles WHERE account_id=${actor}`,'A verified doctor registration is required');
    await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${data.medicineId} AND archived_at IS NULL`);
    const species=data.species.trim().toLowerCase();
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30916,hashtext(${data.medicineId+':'+species}))`);
    const row=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.clinical_dose_rules
      (medicine_id,species,version,protocol,amount_mg_per_kg,min_kg,max_kg,maximum_mg,proposed_by)
      SELECT ${data.medicineId},${species},coalesce(max(version),0)+1,${data.protocol},${data.rate},${data.minWeight},${data.maxWeight},${data.maxAmount},${actor}
      FROM priyopet_workspace.clinical_dose_rules WHERE medicine_id=${data.medicineId} AND species=${species} RETURNING id,version`);
    await auditWorkspace(ctx,'clinical_rule.proposed','clinical_rule',row.id);
    return row;
  },201));
  app.post(api+'/prescribing/rules/:id/decision',handle(clinicians,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({approved:z.boolean(),evidence:z.string().trim().min(10).max(1500)}).strict().parse(ctx.req.body);
    if(data.approved&&!policy()) throw Forbidden('Clinical rule activation requires qualified approval');
    const {tx,actor}=ctx;
    const rule=await first<{proposed_by:string}>(tx,sql`SELECT proposed_by FROM priyopet_workspace.clinical_dose_rules WHERE id=${id} FOR UPDATE`);
    if(rule.proposed_by===actor) throw Forbidden('A second registered doctor must review the rule');
    await first(tx,sql`SELECT account_id FROM priyopet_workspace.doctor_profiles WHERE account_id=${actor}`,'A verified doctor registration is required');
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.clinical_dose_rule_decisions(rule_id,reviewer,approved,evidence)
      VALUES (${id},${actor},${data.approved},${data.evidence})`);
    await auditWorkspace(ctx,'clinical_rule.decided','clinical_rule',id,{after:{approved:data.approved}});
    return {id,approved:data.approved};
  }));
  app.post(api+'/visits/:id/dose-review',handle(clinicians,async(ctx)=>{
    if(!policy()) throw Forbidden('Dose calculation is disabled until the clinical policy is approved');
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({ruleId:uuid,measurementId:uuid,confirmed:z.boolean().default(false)}).strict().parse(ctx.req.body);
    const visit=await visitForDoctor(ctx,id,true);
    const {tx,actor}=ctx;
    const row=await first<{ amount:string; weight:string; version:number; name:string; medicineId:string }>(tx,sql`
      SELECT trim_scale(r.amount_mg_per_kg*m.weight_kg)::text AS amount,m.weight_kg::text AS weight,r.version,k.name,k.id AS "medicineId"
      FROM priyopet_workspace.clinical_dose_rules r
      JOIN priyopet_workspace.clinical_dose_rule_decisions d ON d.rule_id=r.id AND d.approved
      JOIN priyopet_workspace.medicines k ON k.id=r.medicine_id AND k.archived_at IS NULL
      JOIN priyopet_workspace.measurements m ON m.id=${data.measurementId} AND m.visit_id=${id}
      JOIN priyopet_workspace.pets p ON p.id=${visit.pet_id} AND lower(btrim(p.species))=r.species
      WHERE r.id=${data.ruleId} AND m.weight_kg BETWEEN r.min_kg AND r.max_kg
      AND r.amount_mg_per_kg*m.weight_kg<=r.maximum_mg
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clinical_dose_rules n
        JOIN priyopet_workspace.clinical_dose_rule_decisions nd ON nd.rule_id=n.id AND nd.approved
        WHERE n.medicine_id=r.medicine_id AND n.species=r.species AND n.version>r.version)`,
      'No current approved rule applies to this measurement');
    if(!data.confirmed) return {...row,confirmed:false};
    const stored=await tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.clinical_dose_reviews
      (rule_id,visit_id,measurement_id,doctor_id,amount_mg) VALUES(${data.ruleId},${id},${data.measurementId},${actor},${row.amount})
      ON CONFLICT (visit_id,rule_id,measurement_id,doctor_id) DO NOTHING RETURNING id`);
    const result=stored.rows[0]??await first<{id:string}>(tx,sql`SELECT id FROM priyopet_workspace.clinical_dose_reviews
      WHERE visit_id=${id} AND rule_id=${data.ruleId} AND measurement_id=${data.measurementId} AND doctor_id=${actor}`);
    if(stored.rows.length) await auditWorkspace(ctx,'dose_review.confirmed','dose_review',result.id);
    return {...row,id:result.id,confirmed:true};
  }));
  app.post(api+'/consents/:id/attest',handle(clinicians,async(ctx)=>{
    if(process.env.PRIYOPET_SQL_CONSENT_SIGNATURE_APPROVED!=='1') throw Forbidden('Signature evidence policy has not been approved');
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({fileId:uuid,signedOn:calendarDate,verified:z.literal(true)}).strict().parse(ctx.req.body);
    const {tx,actor}=ctx;
    const consent=await first<{visit_id:string;created_day:string}>(tx,sql`SELECT visit_id,
      to_char(created_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS created_day FROM priyopet_workspace.visit_consents WHERE id=${id}`);
    await visitForDoctor(ctx,consent.visit_id,true);
    const time=await first<{today:string}>(tx,sql`SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS today`);
    if(data.signedOn>time.today||data.signedOn<consent.created_day) throw Conflict('Signature date must fit the consent record','WORKFLOW_CONFLICT');
    const file=await first<{payload:Buffer}>(tx,sql`SELECT payload FROM priyopet_workspace.private_files
      WHERE id=${data.fileId} AND visit_id=${consent.visit_id} AND kind='consent' AND removed_at IS NULL FOR UPDATE`);
    const digest=createHash('sha256').update(file.payload).digest('hex');
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.consent_attestations(consent_id,file_id,content_digest,signed_on,attested_by)
      VALUES (${id},${data.fileId},${digest},${data.signedOn},${actor})`);
    await auditWorkspace(ctx,'consent.attested','consent',id);
    return {id,signedOn:data.signedOn};
  }));
}

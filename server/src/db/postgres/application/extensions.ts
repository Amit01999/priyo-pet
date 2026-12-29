import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { visitForDoctor } from './clinic.js';
import { money } from './inventory.js';
import { workspacePdf } from './prescriptions.js';
import { auditWorkspace, clinicians, first, label, notes, operational, pagination, reception, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const storedService=z.object({id:uuid,code:label,label,price_minor:z.string().regex(/^\d+$/),active:z.boolean()});
export const updateService=z.object({expected:storedService.pick({label:true,price_minor:true,active:true}).strict(),
  label,price:money,active:z.boolean()}).strict();

export function mountExtensions(app:Express,api:string,handle:WorkspaceHandler) {
  const managers=operational;
  const administrators=['admin','superadmin'] as const;
  const cashier=[...operational,...reception];
  app.get(api+'/services',handle(cashier,async ({tx})=>(await tx.db.execute(sql`
    SELECT id,code,label,price_minor::text FROM priyopet_workspace.service_catalogue WHERE active ORDER BY label,id`)).rows));
  app.post(api+'/services',handle(managers,async (ctx)=>{
    const {code,label:name,price}=z.object({code:label,label,price:money}).strict().parse(ctx.req.body);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.service_catalogue(code,label,price_minor)
      VALUES (${code.toUpperCase()},${name},${price.toString()}) RETURNING id`);
    await auditWorkspace(ctx,'service.created','service',row.id);
    return row;
  },201));
  app.get(api+'/settings/services',handle(managers,async({tx,req})=>{
    const p=pagination.parse(req.query);
    const term=p.search?.replace(/[\\%_]/g,value=>'\\'+value);
    const {rows}=await tx.db.execute(sql`SELECT id,code,label,price_minor::text,active FROM priyopet_workspace.service_catalogue
      WHERE ${term?sql`label ILIKE ${'%'+term+'%'} OR code ILIKE ${'%'+term+'%'}`:sql`TRUE`}
      ORDER BY active DESC,label,id LIMIT ${p.limit+1} OFFSET ${(p.page-1)*p.limit}`);
    return {items:rows.slice(0,p.limit).map(row=>storedService.parse(row)),hasMore:rows.length>p.limit};
  }));
  app.patch(api+'/settings/services/:id',handle(managers,async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const input=updateService.parse(ctx.req.body);
    const old=storedService.parse(await first(ctx.tx,sql`SELECT id,code,label,price_minor::text,active
      FROM priyopet_workspace.service_catalogue WHERE id=${id} FOR UPDATE`));
    if(old.label!==input.expected.label||old.price_minor!==input.expected.price_minor||old.active!==input.expected.active)
      throw Conflict('Service settings changed. Reload before saving.','WORKFLOW_CONFLICT');
    const updated=storedService.parse(await first(ctx.tx,sql`UPDATE priyopet_workspace.service_catalogue
      SET label=${input.label},price_minor=${input.price.toString()},active=${input.active} WHERE id=${id}
      RETURNING id,code,label,price_minor::text,active`));
    await auditWorkspace(ctx,'service.updated','service',id,{before:old,after:updated});
    return updated;
  }));

  app.patch(api+'/doctors/:id/profile',handle(administrators,async (ctx)=>{
    const publicId=z.string().regex(/^[\da-f]{24}$/).parse(ctx.req.params.id);
    const input=z.object({registration:label,specialty:label.optional()}).strict().parse(ctx.req.body);
    const doctor=await first<{id:string}>(ctx.tx,sql`SELECT id FROM priyopet_identity.accounts WHERE public_id=${publicId} AND staff_role='doctor'
      AND active AND archived_at IS NULL FOR SHARE`);
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.doctor_profiles(account_id,registration,specialty,updated_by)
      VALUES (${doctor.id},${input.registration},${input.specialty??null},${ctx.actor}) ON CONFLICT (account_id)
      DO UPDATE SET registration=excluded.registration,specialty=excluded.specialty,updated_by=excluded.updated_by,updated_at=now()`);
    await auditWorkspace(ctx,'doctor.profile.updated','staff',doctor.id);
    return {id:publicId};
  }));
  app.get(api+'/preventive/regimens',handle([...managers,...clinicians],async ({tx})=>(await tx.db.execute(sql`
    SELECT id,category,name,interval_count,interval_unit FROM priyopet_workspace.preventive_regimens ORDER BY name,id`)).rows));
  app.post(api+'/preventive/regimens',handle(managers,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_REGIMEN_POLICY_APPROVED!=='1') throw Forbidden('Preventive schedule policy is awaiting clinical approval');
    const data=z.object({category:z.enum(['vaccination','deworming','checkup','follow_up']),name:label,
      interval:z.number().int().min(1).max(1200),unit:z.enum(['day','month'])}).strict().parse(ctx.req.body);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.preventive_regimens(category,name,interval_count,interval_unit,configured_by)
      VALUES (${data.category},${data.name},${data.interval},${data.unit},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'regimen.configured','regimen',row.id);
    return row;
  },201));
  app.get(api+'/invoices/:id/returnable',handle(cashier,async (ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.invoices WHERE id=${id} AND status='issued'
      ${ctx.role==='receptionist'?sql`AND created_by=${ctx.actor}`:sql``}`);
    return (await ctx.tx.db.execute(sql`SELECT a.line_id,a.lot_id,l.label,s.lot_number,a.units-
     coalesce((SELECT sum(r.units) FROM priyopet_workspace.product_returns r WHERE r.line_id=a.line_id AND r.lot_id=a.lot_id),0)::int AS eligible_units
      FROM priyopet_workspace.invoice_allocations a JOIN priyopet_workspace.invoice_lines l ON l.id=a.line_id
      JOIN priyopet_workspace.stock_lots s ON s.id=a.lot_id WHERE l.invoice_id=${id} ORDER BY l.position,s.id`)).rows;
  }));
  app.post(api+'/product-returns',handle(cashier,async (ctx)=>{
    const {tx,actor}=ctx;
    const data=z.object({key:uuid,lineId:uuid,lotId:uuid,quantity:z.number().int().min(1).max(10000),reason:label}).strict().parse(ctx.req.body);
    const line=await first<{units:number}>(tx,sql`SELECT a.units FROM priyopet_workspace.invoice_allocations a
      JOIN priyopet_workspace.invoice_lines l ON l.id=a.line_id JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
      WHERE a.line_id=${data.lineId} AND a.lot_id=${data.lotId} AND i.status='issued'
      ${ctx.role==='receptionist'?sql`AND i.created_by=${actor}`:sql``} FOR UPDATE OF a`);
    const result=await tx.db.execute<{id:string;line_id:string;lot_id:string;units:number;reason:string;intake_by:string}>(sql`SELECT
      id,line_id,lot_id,units,reason,intake_by FROM priyopet_workspace.product_returns WHERE request_key=${data.key}`);
    const prior=result.rows[0];
    if(prior) {
      if(prior.line_id!==data.lineId||prior.lot_id!==data.lotId||prior.units!==data.quantity||prior.reason!==data.reason||prior.intake_by!==actor)
        throw Conflict('The return key refers to different details','WORKFLOW_CONFLICT');
      return {id:prior.id};
    }
    const total=await first<{qty:number}>(tx,sql`SELECT coalesce(sum(units),0)::int AS qty FROM priyopet_workspace.product_returns
      WHERE line_id=${data.lineId} AND lot_id=${data.lotId}`);
    if(total.qty+data.quantity>line.units) throw BadRequest('Return exceeds the units originally issued from this lot');
    const row=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.product_returns(request_key,line_id,lot_id,units,reason,intake_by)
      VALUES (${data.key},${data.lineId},${data.lotId},${data.quantity},${data.reason},${actor}) RETURNING id`);
    await auditWorkspace(ctx,'stock_return.intake','return',row.id);
    return row;
  },201));
  app.get(api+'/product-returns',handle(managers,async ({tx,req})=>{
    const page=pagination.parse(req.query);
      return (await tx.db.execute(sql`SELECT r.id,r.units,r.reason,l.label,s.lot_number,r.created_at,d.decision,x.amount_minor::text AS allocated_minor
      FROM priyopet_workspace.product_returns r JOIN priyopet_workspace.invoice_lines l ON l.id=r.line_id
        JOIN priyopet_workspace.stock_lots s ON s.id=r.lot_id LEFT JOIN priyopet_workspace.product_return_decisions d ON d.return_id=r.id
        LEFT JOIN priyopet_workspace.product_refund_allocations x ON x.return_id=r.id
      ORDER BY r.created_at DESC,r.id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api+'/product-returns/:id/decision',handle(managers,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_RETURN_DISPOSITION_APPROVED!=='1') throw Forbidden('Return disposition policy is awaiting approval');
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({decision:z.enum(['quarantine','supplier_return','discard']),reason:label}).strict().parse(ctx.req.body);
    const row=await first<{intake_by:string}>(ctx.tx,sql`SELECT intake_by FROM priyopet_workspace.product_returns WHERE id=${id} FOR UPDATE`);
    if(row.intake_by===ctx.actor) throw Forbidden('Use a distinct return reviewer');
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.product_return_decisions(return_id,decision,reason,actor)
      VALUES (${id},${data.decision},${data.reason},${ctx.actor})`);
    await auditWorkspace(ctx,'stock_return.decided','return',id);
    return {id};
  }));

  app.post(api+'/consent-templates',handle(administrators,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_SURGERY_CONSENT_APPROVED!=='1') throw Forbidden('Consent wording and signature policy are awaiting approval');
    const template=z.object({code:label,locale:z.enum(['bn-BD','en-BD']),body:notes.min(1),approved:z.literal(true)}).strict().parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30912,hashtext(${template.code+':'+template.locale}))`);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.consent_templates(code,locale,version,body,approved_by)
      SELECT ${template.code},${template.locale},coalesce(max(version),0)+1,${template.body},${ctx.actor}
      FROM priyopet_workspace.consent_templates WHERE code=${template.code} AND locale=${template.locale} RETURNING id`);
    await auditWorkspace(ctx,'consent_template.approved','template',row.id);
    return row;
  },201));
  app.get(api+'/consent-templates',handle([...clinicians,...administrators],async ({tx})=>(await tx.db.execute(sql`
    SELECT DISTINCT ON(code,locale) id,code,locale,version FROM priyopet_workspace.consent_templates ORDER BY code,locale,version DESC`)).rows));
  app.get(api+'/visits/:id/consents',handle(clinicians,async (ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    await visitForDoctor(ctx,id);
    return (await ctx.tx.db.execute(sql`SELECT c.id,c.procedure,c.created_at,e.signed_on,e.attested_at
      FROM priyopet_workspace.visit_consents c LEFT JOIN priyopet_workspace.consent_attestations e ON e.consent_id=c.id
      WHERE c.visit_id=${id} ORDER BY c.created_at,c.id`)).rows;
  }));
  app.post(api+'/visits/:id/consents',handle(clinicians,async (ctx)=>{
    if(process.env.PRIYOPET_SQL_SURGERY_CONSENT_APPROVED!=='1') throw Forbidden('Consent wording and signature policy are awaiting approval');
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({templateId:uuid,procedure:label}).strict().parse(ctx.req.body);
    await visitForDoctor(ctx,id);
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.consent_templates WHERE id=${data.templateId}`);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.visit_consents(visit_id,template_id,procedure,prepared_by)
      VALUES (${id},${data.templateId},${data.procedure},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'consent.prepared','consent',row.id);
    return row;
  },201));
  app.get(api+'/consents/:id/pdf',handle(clinicians,async (ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const row=await first<{visit_id:string;procedure:string;body:string}>(ctx.tx,sql`
      SELECT c.visit_id,c.procedure,t.body FROM priyopet_workspace.visit_consents c JOIN priyopet_workspace.consent_templates t ON t.id=c.template_id
      JOIN priyopet_workspace.visits v ON v.id=c.visit_id WHERE c.id=${id} AND v.doctor_id=${ctx.actor}`);
    const visit=await visitForDoctor(ctx,row.visit_id);
    const names=await first<{pet:string;guardian:string}>(ctx.tx,sql`SELECT p.name AS pet,c.name AS guardian
      FROM priyopet_workspace.pets p JOIN priyopet_workspace.clients c ON c.id=p.client_id WHERE p.id=${visit.pet_id}`);
    ctx.res.set({ 'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="consent-'+id+'.pdf"' });
    await auditWorkspace(ctx,'consent.downloaded','consent',id);
    return workspacePdf('সম্মতি ফর্ম / Consent form',[names.pet+' · '+names.guardian,row.procedure,row.body,
      'Signature / স্বাক্ষর ____________________','Date / তারিখ ____________________']);
  }));
}

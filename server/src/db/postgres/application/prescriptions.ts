import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Express } from 'express';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict } from '../../../errors/httpErrors.js';
import { formatDhakaTimestamp } from '../../../localization/display.js';
import { visitForDoctor } from './clinic.js';
import { auditWorkspace, clinicians, first, label, notes, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';
import { issueVerification, verificationForDocument } from './verifications.js';
import { documentDeliveryInput, enqueuePrivateDocument } from './documentDelivery.js';
import { snapshotDocumentBranding,type DocumentBranding,type DocumentLogoReader } from './documentBranding.js';
import { attachableVersion, issuePrescriptionInput, mountDoctorSignatures } from './doctorSignatures.js';

const font = fileURLToPath(new URL('../../../..' + '/assets/fonts/NotoSansBengali-Regular.ttf', import.meta.url));
const boldFont=fileURLToPath(new URL('../../../../assets/fonts/NotoSansBengali-Bold.ttf',import.meta.url));
const logo = fileURLToPath(new URL('../../../../assets/logo1.png', import.meta.url));
const entry = z.object({ medicine:label, strength:label, dose:label, frequency:label, duration:label, instructions:notes.default(''),
  medicineId:uuid.optional(),doseReviewId:uuid.optional() }).strict();
const templateBody=z.object({name:label,directions:notes.default(''),items:z.array(entry.omit({doseReviewId:true})).min(1).max(30)}).strict();

export async function workspacePdf(title: string, lines: string[], format: 'a4' | 'thermal' = 'a4', verification?:string,
  clinic?:DocumentBranding, signature?:Buffer) {
  const qr = verification ? await QRCode.toBuffer(verification,{width:112,margin:2}) : undefined;
  const paper: [number,number] = [226.8, Math.max(290, 100 + lines.length * 29)];
  return new Promise<Buffer>((resolve,reject) => {
    const pdf = new PDFDocument({size:format==='thermal'?paper:'A4',margin:format==='thermal'?14:42,
      info:{Title:title,Author:clinic?.displayName??'PriyoPet'}});
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    const image=clinic?.logoPng?Buffer.from(clinic.logoPng,'base64'):existsSync(logo)?logo:undefined;
    if(image)pdf.image(image,{width:format==='thermal'?52:90});
    pdf.font(boldFont).fillColor('#134c46').fontSize(format==='thermal'?14:22).text(clinic?.displayName??'PriyoPet');
    const contact=clinic?[clinic.address,clinic.phone,clinic.email].filter(Boolean):[];
    if(contact.length)pdf.font(font).fontSize(format==='thermal'?8:10).text(contact.join(' · '));
    pdf.moveDown(0.5).fontSize(format==='thermal'?11:15).text(title);
    pdf.moveDown().font(font).fillColor('#26392b').fontSize(format==='thermal'?9:11);
    for (const line of lines) pdf.text(line,{lineGap:2,paragraphGap:format==='thermal'?3:6});
    if(clinic?.documentFooter)pdf.moveDown().text(clinic.documentFooter);
    if(signature) {
      pdf.moveDown().text('চিকিৎসকের স্বাক্ষর / Doctor signature');
      pdf.image(signature,{fit:[145,50]});
    }
    if (qr) pdf.image(qr,{width:100});
    pdf.end();
  });
}

export function mountPrescriptions(app: Express, api: string, handle: WorkspaceHandler,documentLogo?:DocumentLogoReader) {
  mountDoctorSignatures(app,api,handle);
  const path = api + '/visits/:id/prescriptions';
  app.get(api+'/prescription-templates',handle(clinicians,async({tx,actor})=>
    (await tx.db.execute(sql`SELECT id,name,directions,items,revision FROM priyopet_workspace.prescription_templates
      WHERE doctor_id=${actor} AND archived_at IS NULL ORDER BY name,id LIMIT 100`)).rows));
  app.post(api+'/prescription-templates',handle(clinicians,async(ctx)=>{
    const data=templateBody.parse(ctx.req.body);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.prescription_templates(doctor_id,name,directions,items)
      VALUES (${ctx.actor},${data.name},${data.directions},${JSON.stringify(data.items)}::jsonb) RETURNING id`);
    await auditWorkspace(ctx,'prescription_template.created','template',row.id);
    return row;
  },201));
  app.patch(api+'/prescription-templates/:id',handle(clinicians,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=templateBody.extend({revision:z.number().int().min(0)}).strict().parse(ctx.req.body);
    const row=await first<{revision:number}>(ctx.tx,sql`SELECT revision FROM priyopet_workspace.prescription_templates
      WHERE id=${id} AND doctor_id=${ctx.actor} AND archived_at IS NULL FOR UPDATE`);
    if(row.revision!==data.revision) throw Conflict('This template was edited','WORKFLOW_CONFLICT');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.prescription_templates SET name=${data.name},
      directions=${data.directions},items=${JSON.stringify(data.items)}::jsonb,revision=revision+1 WHERE id=${id}`);
    await auditWorkspace(ctx,'prescription_template.updated','template',id);
    return {id,revision:row.revision+1};
  }));
  app.delete(api+'/prescription-templates/:id',handle(clinicians,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    await first(ctx.tx,sql`UPDATE priyopet_workspace.prescription_templates SET archived_at=now(),revision=revision+1
      WHERE id=${id} AND doctor_id=${ctx.actor} AND archived_at IS NULL RETURNING id`);
    await auditWorkspace(ctx,'prescription_template.archived','template',id);
    return {id};
  }));
  app.get(path, handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    await visitForDoctor(ctx,id);
    return (await ctx.tx.db.execute(sql`SELECT id,predecessor_id,version,issued_at,directions,created_at FROM priyopet_workspace.prescriptions
      WHERE visit_id=${id} ORDER BY version DESC`)).rows;
  }));
  app.post(path, handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const source=z.union([z.object({templateId:uuid}).strict(),
      z.object({directions:notes.default(''),items:z.array(entry).min(1).max(30)}).strict()]).parse(ctx.req.body);
    await visitForDoctor(ctx,id,true);
    const input='templateId' in source ? templateBody.parse(await first(ctx.tx,sql`
      SELECT name,directions,items FROM priyopet_workspace.prescription_templates
      WHERE id=${source.templateId} AND doctor_id=${ctx.actor} AND archived_at IS NULL FOR SHARE`)) : source;
    const row = await first<{ id: string; version: number }>(ctx.tx, sql`INSERT INTO priyopet_workspace.prescriptions(visit_id,version,author_id,directions,predecessor_id)
      SELECT ${id},coalesce(prior.version,0)+1,${ctx.actor},${input.directions},prior.id FROM (VALUES(1)) anchor(value)
      LEFT JOIN LATERAL (SELECT id,version FROM priyopet_workspace.prescriptions WHERE visit_id=${id} ORDER BY version DESC LIMIT 1) prior ON true
      RETURNING id,version`);
    const values=[];
    for(const [i,line] of input.items.entries()) {
      const reviewed=('doseReviewId' in line ? line.doseReviewId : undefined) as string|undefined;
      const medicine=line.medicineId ? await first<{name:string;strength:string|null}>(ctx.tx,sql`
        SELECT name,strength FROM priyopet_workspace.medicines WHERE id=${line.medicineId} AND archived_at IS NULL FOR SHARE`) : undefined;
      let dose=line.dose;
      if(reviewed) {
        if(!line.medicineId||process.env.PRIYOPET_SQL_DOSE_POLICY_APPROVED!=='1') throw BadRequest('An active clinical policy and catalogued medicine are required');
        const record=await first<{amount:string}>(ctx.tx,sql`SELECT trim_scale(d.amount_mg)::text AS amount
          FROM priyopet_workspace.clinical_dose_reviews d JOIN priyopet_workspace.clinical_dose_rules r ON r.id=d.rule_id
          WHERE d.id=${reviewed} AND d.visit_id=${id} AND d.doctor_id=${ctx.actor} AND r.medicine_id=${line.medicineId}`);
        dose=record.amount+' mg';
      }
      values.push(sql`(${row.id},${i+1},${medicine?.name??line.medicine},${medicine?.strength??line.strength},${dose},
        ${line.frequency},${line.duration},${line.instructions},${line.medicineId??null},${reviewed??null})`);
    }
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.prescription_items(prescription_id,position,medicine,strength,dose,frequency,duration,instructions,medicine_id,dose_review_id)
      VALUES ${sql.join(values,sql`,`)}`);
    await auditWorkspace(ctx,'prescription.drafted','prescription',row.id);
    return row;
  },201));
  app.post(api + '/prescriptions/:id/issue', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const confirmation = issuePrescriptionInput.parse(ctx.req.body);
    const target=await first<{visit_id:string}>(ctx.tx,sql`SELECT visit_id FROM priyopet_workspace.prescriptions WHERE id=${id}`);
    await visitForDoctor(ctx,target.visit_id,true);
    const item=await first<{visit_id:string;issued_at:Date|null;version:number}>(ctx.tx,
      sql`SELECT visit_id,issued_at,version FROM priyopet_workspace.prescriptions WHERE id=${id} FOR UPDATE`);
    if (item.issued_at) return { id, issuedAt:item.issued_at };
    const signature=confirmation.signatureId ? await attachableVersion(ctx,confirmation.signatureId) : undefined;
    const current = await first<{ version: number }>(ctx.tx,sql`SELECT MAX(version) AS version FROM priyopet_workspace.prescriptions WHERE visit_id=${item.visit_id}`);
    if (item.version !== current.version || !confirmation.confirmed) throw Conflict('Issue the latest reviewed version', 'WORKFLOW_CONFLICT');
    const outdated=await ctx.tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.prescription_items i
      JOIN priyopet_workspace.clinical_dose_reviews d ON d.id=i.dose_review_id
      JOIN priyopet_workspace.clinical_dose_rules r ON r.id=d.rule_id
      WHERE i.prescription_id=${id} AND (NOT ${process.env.PRIYOPET_SQL_DOSE_POLICY_APPROVED==='1'} OR EXISTS(
        SELECT 1 FROM priyopet_workspace.clinical_dose_rules newer
        JOIN priyopet_workspace.clinical_dose_rule_decisions nd ON nd.rule_id=newer.id AND nd.approved
        WHERE newer.medicine_id=r.medicine_id AND newer.species=r.species AND newer.version>r.version)) LIMIT 1`);
    if(outdated.rows.length) throw Conflict('Review the dose under the current approved rules before issuing', 'WORKFLOW_CONFLICT');
    const doctor = await first<{registration:string;name:string}>(ctx.tx,sql`SELECT d.registration,a.name
      FROM priyopet_workspace.doctor_profiles d JOIN priyopet_identity.accounts a ON a.id=d.account_id
      WHERE d.account_id=${ctx.actor}`,
      'Configure your verified professional registration before issuing a prescription');
    const patient=await first<{name:string}>(ctx.tx,sql`SELECT p.name FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      WHERE v.id=${item.visit_id}`);
    const record = await first(ctx.tx,sql`UPDATE priyopet_workspace.prescriptions SET issued_at=now(),
      doctor_registration=${doctor.registration},doctor_name=${doctor.name},patient_name=${patient.name}
      WHERE id=${id} RETURNING id,issued_at`);
    await issueVerification(ctx.tx,'prescription',id);
    const snapshot=await readPrescription(ctx,id);
    const payload=await renderPrescription(ctx,id,snapshot,await snapshotDocumentBranding(ctx.tx,documentLogo),signature);
    const sha256=createHash('sha256').update(payload).digest('hex');
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.prescription_artifacts(prescription_id,payload,sha256)
      VALUES(${id},${payload},${sha256})`);
    if(confirmation.signatureId)await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.prescription_signature_evidence
      (prescription_id,signature_id) VALUES(${id},${confirmation.signatureId})`);
    await auditWorkspace(ctx,'prescription.issued','prescription',id);
    return record;
  }));
  app.get(api+'/prescriptions/:id',handle(clinicians,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const record=await first<{visit_id:string}>(ctx.tx,sql`SELECT id,visit_id,version,issued_at,directions FROM priyopet_workspace.prescriptions WHERE id=${id}`);
    await visitForDoctor(ctx,record.visit_id);
    const lines=await ctx.tx.db.execute(sql`SELECT position,medicine,strength,dose,frequency,duration,instructions FROM priyopet_workspace.prescription_items
      WHERE prescription_id=${id} ORDER BY position`);
    return {...record,items:lines.rows};
  }));
  async function readPrescription(ctx:ActionContext,id:string) {
    const item = await first<{ visit_id:string; client_id:string; version:number; directions:string; pet:string; doctor:string; doctor_registration:string|null; issued_at:string|Date }>(ctx.tx, sql`
      SELECT r.visit_id,p.client_id,r.version,r.directions,coalesce(r.patient_name,p.name) AS pet,
        coalesce(r.doctor_name,d.name) AS doctor,r.issued_at,r.doctor_registration
      FROM priyopet_workspace.prescriptions r JOIN priyopet_workspace.visits v ON v.id=r.visit_id
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      JOIN priyopet_identity.accounts d ON d.id=r.author_id WHERE r.id=${id} AND r.issued_at IS NOT NULL AND v.doctor_id=${ctx.actor}`);
    await visitForDoctor(ctx,item.visit_id);
    return item;
  }
  async function renderPrescription(ctx:ActionContext,id:string,item:Awaited<ReturnType<typeof readPrescription>>,clinic?:DocumentBranding,signature?:Buffer) {
    const result = await ctx.tx.db.execute<z.infer<typeof entry>>(sql`SELECT medicine,strength,dose,frequency,duration,instructions
      FROM priyopet_workspace.prescription_items WHERE prescription_id=${id} ORDER BY position`);
    const issued=formatDhakaTimestamp(item.issued_at,'en-BD');
    const lines = ['রোগী / Patient: '+item.pet,'চিকিৎসক / Doctor: '+item.doctor,
      'নিবন্ধন / Registration: '+(item.doctor_registration??'—'),
      'ইস্যুর তারিখ / Issued: '+issued+' · সংস্করণ / Version '+item.version,
      ...result.rows.flatMap((line,index)=>[
        (index+1)+'. '+line.medicine+' · '+line.strength,
        'মাত্রা / Dose: '+line.dose+' · ব্যবহারের হার / Frequency: '+line.frequency+' · সময়কাল / Duration: '+line.duration,
        ...(line.instructions?['নির্দেশনা / Instructions: '+line.instructions]:[]),
      ]), ...(item.directions?['সাধারণ নির্দেশনা / Directions: '+item.directions]:[])];
    return workspacePdf('প্রেসক্রিপশন / Prescription',lines,'a4',await verificationForDocument(ctx.tx,'prescription',id),clinic,signature);
  }
  async function issuedPrescription(ctx:ActionContext,id:string,item:Awaited<ReturnType<typeof readPrescription>>) {
    const {rows:[artifact]}=await ctx.tx.db.execute<{payload:Buffer;sha256:string}>(sql`SELECT payload,sha256
      FROM priyopet_workspace.prescription_artifacts WHERE prescription_id=${id}`);
    if(!artifact)return renderPrescription(ctx,id,item);
    if(createHash('sha256').update(artifact.payload).digest('hex')!==artifact.sha256)throw new Error('Issued prescription integrity check failed');
    return artifact.payload;
  }
  app.get(api + '/prescriptions/:id/pdf', handle(clinicians, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const item=await readPrescription(ctx,id);
    ctx.res.set({ 'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="prescription-' + id + '.pdf"' });
    await auditWorkspace(ctx,'prescription.downloaded','prescription',id);
    return issuedPrescription(ctx,id,item);
  }));
  app.post(api+'/prescriptions/:id/delivery',handle(clinicians,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=documentDeliveryInput.parse(ctx.req.body);
    const item=await readPrescription(ctx,id);
    return enqueuePrivateDocument(ctx,'prescription',id,item.client_id,data,()=>issuedPrescription(ctx,id,item));
  },202));
}

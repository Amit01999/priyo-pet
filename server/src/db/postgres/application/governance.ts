import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { auditWorkspace, first, label, type WorkspaceHandler } from './workspaceSupport.js';
import { mountDocumentSettings } from './documentSettings.js';
import { unavailableStorage,type StorageUsage } from './b2Usage.js';
import { readOperatingPolicy } from './operatingPolicy.js';

const all = ['admin','superadmin','doctor','receptionist','manager'] as const;
const admins = ['admin','superadmin'] as const;
const roles = z.enum(['admin','doctor','receptionist','manager']);
const areas = z.enum(['registry','clinical','inventory','billing','communications','reports']);
const locale = z.enum(['bn-BD','en-BD']);
export const clinicProfileInput=z.object({displayName:label,phone:z.string().trim().max(40).regex(/^[+\d ()-]*$/),
  email:z.union([z.string().trim().email().max(254),z.literal('')]),address:z.string().trim().max(250),
  documentFooter:z.string().trim().max(250)}).strict();
const defaultClinicProfile={displayName:'PriyoPet',phone:'',email:'',address:'',documentFooter:''};

export async function readClinicProfile(tx:Scope) {
  const {rows:[row]}=await tx.db.execute<{value:unknown;revision:number}>(sql`SELECT value,revision FROM priyopet_workspace.workspace_settings WHERE key='clinic_profile'`);
  return {profile:row?clinicProfileInput.parse(row.value):defaultClinicProfile,revision:row?.revision??0};
}
const settings = z.object({
  clinicLabel:label, defaultLocale:locale,
  refreshSeconds:z.number().int().min(15).max(300),
  inventoryVelocityDays:z.number().int().min(1).max(365).nullable(),
  inventoryFastUnits:z.number().int().min(1).max(1000000).nullable(),
  inventorySlowUnits:z.number().int().min(0).max(1000000).nullable(),
  clientPhonePolicy:z.enum(['warning','block-new']).default('warning'),
}).strict().superRefine((data,ctx)=>{
  const stock=[data.inventoryVelocityDays,data.inventoryFastUnits,data.inventorySlowUnits];
  if(stock.some(x=>x===null)&&stock.some(x=>x!==null))ctx.addIssue({code:'custom',path:['inventoryVelocityDays'],message:'Set all velocity fields together'});
  if(data.inventoryFastUnits!==null&&data.inventorySlowUnits!==null&&data.inventoryFastUnits<=data.inventorySlowUnits)
    ctx.addIssue({code:'custom',path:['inventoryFastUnits'],message:'Fast threshold must be greater than slow threshold'});
});
const defaults:z.infer<typeof settings>={clinicLabel:'PriyoPet',defaultLocale:'bn-BD',refreshSeconds:30,
  inventoryVelocityDays:null,inventoryFastUnits:null,inventorySlowUnits:null,clientPhonePolicy:'warning'};
export const governanceInputs = {
  profile:z.object({revision:z.number().int().nonnegative(),profile:clinicProfileInput}).strict(),
  preferences:z.object({locale}).strict(),
  system:z.object({revision:z.number().int().nonnegative(),settings}).strict(),
  restrictions:z.object({role:roles,area:areas,restricted:z.boolean()}).strict(),
};

export async function readWorkspaceSettings(tx:Scope) {
  const result=await tx.db.execute<{ value:unknown; revision:number }>(sql`SELECT value,revision FROM priyopet_workspace.workspace_settings
    WHERE key='workspace' `);
  const row=result.rows[0];
  return {revision:row?.revision??0,settings:row?settings.parse(row.value):defaults};
}

export function areaFor(path:string) {
  if(path.startsWith('/api/workspace/settings/sms-events'))return 'communications';
  if(path.startsWith('/api/workspace/settings/public-clinic'))return 'clinical';
  if(path.startsWith('/api/workspace/settings/services'))return 'billing';
  const key=path.split('/')[3];
  if(path.endsWith('/appointments')&&key==='clients')return 'clinical';
  if(['clients','client-links','client-merges','shared-phone-reviews','data-requests'].includes(key)) return 'registry';
  if(['appointments','schedules','schedule-overview','visits','pets','alerts','prescriptions','prescription-templates','prescribing','doctor-signature','files','consents','consent-templates','preventive'].includes(key)) return 'clinical';
  if(['medicines','suppliers','lots','purchases','inventory'].includes(key)) return 'inventory';
  if(['billing','invoices','payments','cash','refunds','product-returns','services'].includes(key)) return 'billing';
  if(key==='comms') return 'communications';
  if(['reports','dashboard','commission-rates','commission-settlements'].includes(key)) return 'reports';
}

export function mountGovernance(app:Express,api:string,handle:WorkspaceHandler,storageUsage?:()=>Promise<StorageUsage>) {
  mountDocumentSettings(app,api,handle);
  app.get(api+'/settings/storage',handle(admins,async()=>storageUsage?storageUsage():unavailableStorage));
  app.get(api+'/settings/clinic-profile',handle(admins,async ({tx})=>readClinicProfile(tx)));
  app.patch(api+'/settings/clinic-profile',handle(admins,async ctx=>{
    const input=governanceInputs.profile.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,12)`);
    const current=await readClinicProfile(ctx.tx);
    if(input.revision!==current.revision)throw Conflict('Clinic profile changed. Reload before saving.','WORKFLOW_CONFLICT');
    const saved=await first<{revision:number}>(ctx.tx,sql`INSERT INTO priyopet_workspace.workspace_settings(key,value,updated_by)
      VALUES('clinic_profile',${JSON.stringify(input.profile)}::jsonb,${ctx.actor}) ON CONFLICT(key) DO UPDATE SET
      value=excluded.value,revision=workspace_settings.revision+1,updated_by=excluded.updated_by,updated_at=now() RETURNING revision`);
    await auditWorkspace(ctx,'clinic_profile.updated','workspace',undefined,{before:{revision:current.revision},after:{revision:saved.revision}});
    return {profile:input.profile,revision:saved.revision};
  }));
  app.get(api+'/settings/ops-health',handle(admins,async ({tx})=>{
    const worker=await tx.db.execute(sql`SELECT task AS id,last_attempt_at,last_success_at,consecutive_failures,processed
      FROM priyopet_workspace.automation_health ORDER BY task`);
    const queues=await tx.db.execute(sql`SELECT 'messages' AS id,count(*) FILTER(WHERE status='queued' AND due_at<=now())::int AS due,
        count(*) FILTER(WHERE status='working' AND claim_until<=now())::int AS stale,
        count(*) FILTER(WHERE status IN ('uncertain','failed'))::int AS review FROM priyopet_workspace.message_jobs
      UNION ALL SELECT 'inventory-digest',count(*) FILTER(WHERE status='queued' AND due_at<=now())::int,
        count(*) FILTER(WHERE status='working' AND claim_until<=now())::int,
        count(*) FILTER(WHERE status IN ('uncertain','failed'))::int FROM priyopet_workspace.inventory_digest_jobs
      UNION ALL SELECT 'held-checkouts',0,0,count(*)::int FROM priyopet_sales.checkout_attempts WHERE state='Held'
      UNION ALL SELECT 'stock-restoration',0,0,count(*)::int FROM priyopet_sales.orders WHERE restoration='Pending'`);
    const backup=await first<{last_verified:Date|null;last_separate_copy:Date|null;monthly_restore_due:boolean}>(tx,sql`SELECT max(created_at) AS last_archive,max(verified_at) AS last_verified,
      max(separate_copy_at) AS last_separate_copy,max(restored_at) AS last_restore,
      NOT coalesce(bool_or(date_trunc('month',restored_at AT TIME ZONE 'Asia/Dhaka')=
        date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')),false) AS monthly_restore_due
      FROM priyopet_workspace.backup_runs`);
    const scheduled=process.env.PRIYOPET_SQL_BACKGROUND_APPROVED==='1';
    const alerts = [
      ...(!scheduled?['worker_disabled']:[]),
      ...(worker.rows.some(row=>Number(row.consecutive_failures)>0)?['worker_failed']:[]),
      ...(queues.rows.some(row=>Number(row.stale)>0)?['expired_queue_claim']:[]),
      ...(queues.rows.some(row=>Number(row.review)>0)?['queue_review_required']:[]),
      ...(!backup.last_verified || Date.now()-Number(backup.last_verified)>86_400_000?['verified_backup_overdue']:[]),
      ...(!backup.last_separate_copy || Date.now()-Number(backup.last_separate_copy)>86_400_000?['independent_backup_overdue']:[]),
      ...(backup.monthly_restore_due?['monthly_restore_due']:[]),
    ];
    return {worker:worker.rows,queues:queues.rows,backup,scheduled,alerts};
  }));
  app.get(api+'/preferences',handle(all,async ({tx,actor,role})=>{
    const config=await readWorkspaceSettings(tx);
    const personal=await tx.db.execute<{locale:string}>(sql`SELECT locale FROM priyopet_workspace.staff_preferences WHERE account_id=${actor}`);
    const denied=await tx.db.execute<{area:string}>(sql`SELECT area FROM priyopet_workspace.role_restrictions WHERE role=${role} ORDER BY area`);
    return {locale:personal.rows[0]?.locale??config.settings.defaultLocale,clinicLabel:config.settings.clinicLabel,
      invoicePrint:(await readOperatingPolicy(tx)).value.invoicePrint,
      refreshSeconds:config.settings.refreshSeconds,deniedAreas:denied.rows.map(r=>r.area)};
  }));
  app.patch(api+'/preferences',handle(all,async (ctx)=>{
    const input=governanceInputs.preferences.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.staff_preferences(account_id,locale) VALUES(${ctx.actor},${input.locale})
      ON CONFLICT(account_id) DO UPDATE SET locale=excluded.locale,changed_at=now()`);
    return input;
  }));
  app.get(api+'/settings/system',handle(admins,async ({tx})=>readWorkspaceSettings(tx)));
  app.patch(api+'/settings/system',handle(admins,async (ctx)=>{
    const input=governanceInputs.system.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,10)`);
    const old=await readWorkspaceSettings(ctx.tx);
    if(input.revision!==old.revision) throw Conflict('Workspace settings changed. Reload before saving.','WORKFLOW_CONFLICT');
    const savedSettings={...input.settings,clientPhonePolicy:Object.hasOwn(ctx.req.body.settings,'clientPhonePolicy')?
      input.settings.clientPhonePolicy:old.settings.clientPhonePolicy};
    if(savedSettings.inventoryVelocityDays!==null&&process.env.PRIYOPET_SQL_VELOCITY_POLICY_APPROVED!=='1')
      throw Forbidden('Inventory velocity thresholds require approved stock policy');
    if(savedSettings.clientPhonePolicy==='block-new'&&process.env.PRIYOPET_SQL_CANONICAL_CLIENT_PHONE_APPROVED!=='1')
      throw Forbidden('Client phone uniqueness requires approved identity policy');
    const row=await first<{revision:number}>(ctx.tx,sql`INSERT INTO priyopet_workspace.workspace_settings(key,value,updated_by)
      VALUES('workspace',${JSON.stringify(savedSettings)}::jsonb,${ctx.actor})
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=workspace_settings.revision+1,updated_by=excluded.updated_by,updated_at=now()
      RETURNING revision`);
    await auditWorkspace(ctx,'settings.updated','workspace',undefined,{before:old.settings,after:savedSettings});
    return {revision:row.revision,settings:savedSettings};
  }));
  app.get(api+'/settings/permissions',handle(admins,async ({tx})=>
    (await tx.db.execute(sql`SELECT role,area,added_at FROM priyopet_workspace.role_restrictions ORDER BY role,area`)).rows));
  app.patch(api+'/settings/permissions',handle(['superadmin'],async (ctx)=>{
    const input=governanceInputs.restrictions.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,11)`);
    const existing=await ctx.tx.db.execute(sql`SELECT role FROM priyopet_workspace.role_restrictions WHERE role=${input.role} AND area=${input.area}`);
    if(input.restricted) await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.role_restrictions(role,area,added_by)
      VALUES(${input.role},${input.area},${ctx.actor}) ON CONFLICT DO NOTHING`);
    else await ctx.tx.db.execute(sql`DELETE FROM priyopet_workspace.role_restrictions WHERE role=${input.role} AND area=${input.area}`);
    await auditWorkspace(ctx,'permissions.updated','workspace',undefined,{before:{...input,restricted:existing.rows.length!==0},after:input});
    return input;
  }));
}

import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { assetScope, lockAssetReferences } from '../assets/lifecycle.js';
import { readClinicProfile } from './governance.js';
import { auditWorkspace, first,readWorkspaceRecord,saveWorkspaceRecord, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const hours = z.string().trim().max(800);
const payment = z.discriminatedUnion('mode', [
  z.object({ mode:z.literal('inherit') }).strict(),
  z.object({ mode:z.literal('disabled') }).strict(),
  z.object({ mode:z.literal('manual'), merchant:z.string().trim().regex(/^01[3-9]\d{8}$/), qrId:uuid.nullable(),
    qrVerified:z.boolean() }).strict(),
]);
const website = z.object({published:z.boolean(), hoursEn:hours, hoursBn:hours, logoId:uuid.nullable()}).strict();
const business = z.object({website,shop:payment,campaign:payment}).strict();
export const saveBusinessSettings = z.object({revision:z.number().int().nonnegative(),settings:business}).strict();
export const finishSetupInput = z.object({revision:z.number().int().nonnegative(),reviewed:z.literal(true)}).strict();
const defaults:z.infer<typeof business>={website:{published:false,hoursEn:'',hoursBn:'',logoId:null},shop:{mode:'inherit'},campaign:{mode:'inherit'}};
const setupState=z.object({settings:business,completedAt:z.string().datetime().nullable()}).strict();
type Payment = z.infer<typeof payment>;
export const setupStages=['clinic','website','operations','payments','policies','privacy','review'] as const;
const setupStage=z.enum(setupStages);
const setupProgress=z.object({step:setupStage,reviewed:z.array(setupStage).max(setupStages.length),skipped:z.array(setupStage).max(setupStages.length)})
  .strict().refine(value=>new Set([...value.reviewed,...value.skipped]).size===value.reviewed.length+value.skipped.length&&
    value.skipped.every(step=>step!=='clinic'&&step!=='review'),'Each optional setup step can have exactly one review state');
export const saveSetupProgress=z.object({revision:z.number().int().nonnegative(),value:setupProgress}).strict();
const initialProgress:z.infer<typeof setupProgress>={step:'clinic',reviewed:[],skipped:[]};

export async function readBusinessSettings(tx:Scope) {
  if(tx.t.schema.schemaName!=='priyopet_commerce')return {settings:defaults,completedAt:null,revision:0};
  const {rows:[row]}=await tx.db.execute<{value:unknown;revision:number}>(sql`SELECT value,revision FROM priyopet_workspace.workspace_settings WHERE key='business_setup'`);
  const state=row?setupState.parse(row.value):{settings:defaults,completedAt:null};
  return {...state,revision:row?.revision??0};
}

export async function availablePublicImage(tx:Scope,id:string|null) {
  if(!id)return null;
  const {rows:[asset]}=await tx.db.execute<{provider:string}>(sql`SELECT provider FROM priyopet_files.assets
    WHERE provider_key=${id} AND provider IN ('priyopet-b2-product','priyopet-local-product')
      AND state='Available' AND ownership='attested' AND visibility='public' AND purpose='product'`);
  if(!asset)return null;
  return '/api/files/'+(asset.provider==='priyopet-b2-product'?'b2-images/':'product-images/')+id;
}

export async function publicBusinessProfile(tx:Scope) {
  const {settings}=await readBusinessSettings(tx);
  if(!settings.website.published)return null;
  const {profile}=await readClinicProfile(tx);
  return {displayName:profile.displayName,phone:profile.phone,email:profile.email,address:profile.address,
    hoursEn:settings.website.hoursEn,hoursBn:settings.website.hoursBn,logoUrl:await availablePublicImage(tx,settings.website.logoId)};
}

export async function businessPayment(tx:Scope,channel:'shop'|'campaign', options:{enabled:boolean;legacyMerchant?:string;legacyEnabled?:boolean}) {
  if(!options.enabled)return {merchant:'',qrUrl:null,blocked:true};
  const {settings}=await readBusinessSettings(tx);
  const method=settings[channel];
  if(method.mode==='disabled')return {merchant:'',qrUrl:null,blocked:true};
  if(method.mode==='inherit')return {merchant:options.legacyEnabled===false?'':options.legacyMerchant??'',qrUrl:null,blocked:options.legacyEnabled===false};
  return {merchant:method.merchant,qrUrl:method.qrVerified?await availablePublicImage(tx,method.qrId):null,blocked:false};
}

function validateQr(method:Payment,current:Payment) {
  if(method.mode!=='manual')return;
  if(Boolean(method.qrId)!==method.qrVerified)throw Conflict('Confirm the merchant QR before saving it','WORKFLOW_CONFLICT');
  if(method.qrId&&current.mode==='manual'&&current.qrId===method.qrId&&current.merchant!==method.merchant)
    throw Conflict('Clear or replace the previous merchant QR when changing the number','WORKFLOW_CONFLICT');
}

export function mountBusinessSettings(app:Express,api:string,handle:WorkspaceHandler) {
  const path=api+'/settings/business';
  const admins=['admin','superadmin'] as const;
  const read=async (tx:Scope)=>{
    const state=await readBusinessSettings(tx);
    return {...state,clinicConfigured:(await readClinicProfile(tx)).revision>0};
  };
  app.get(path,handle(admins,({tx})=>read(tx)));
  const progress=api+'/settings/setup-progress';
  const readProgress=(tx:Scope)=>readWorkspaceRecord(tx,'setup_progress',setupProgress,initialProgress);
  app.get(progress,handle(admins,({tx})=>readProgress(tx)));
  app.patch(progress,handle(admins,async ctx=>{
    const input=saveSetupProgress.parse(ctx.req.body);
    if(input.value.reviewed.includes('clinic')&&(await readClinicProfile(ctx.tx)).revision===0)
      throw Conflict('Save the clinic profile before marking it reviewed','WORKFLOW_CONFLICT');
    const saved=await saveWorkspaceRecord(ctx,'setup_progress',input.revision,input.value);
    await auditWorkspace(ctx,'business.setup_progress_saved','workspace',undefined,{after:{...saved.value,revision:saved.revision}});
    return saved;
  }));
  app.patch(path,handle(admins,async ctx=>{
    const input=saveBusinessSettings.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,14)`);
    const old=await read(ctx.tx);
    if(input.revision!==old.revision)throw Conflict('Business settings changed. Reload before saving.','WORKFLOW_CONFLICT');
    if(ctx.role!=='superadmin'&&(['shop','campaign'] as const).some(key=>JSON.stringify(input.settings[key])!==JSON.stringify(old.settings[key])))
      throw Forbidden('Only a superadmin can change public payment instructions');
    if(input.settings.website.published&&!old.clinicConfigured)throw Conflict('Save the clinic profile before publishing it','WORKFLOW_CONFLICT');
    for(const key of ['shop','campaign'] as const)validateQr(input.settings[key],old.settings[key]);
    await lockAssetReferences(assetScope(ctx.tx));
    const ids=[input.settings.website.logoId,...[input.settings.shop,input.settings.campaign].flatMap(method=>method.mode==='manual'?[method.qrId]:[])];
    for(const id of new Set(ids))if(id&&!await availablePublicImage(ctx.tx,id))throw Conflict('Select an available public image','WORKFLOW_CONFLICT');
    const value={settings:input.settings,completedAt:old.completedAt};
    const saved=await first<{revision:number}>(ctx.tx,sql`INSERT INTO priyopet_workspace.workspace_settings(key,value,updated_by)
      VALUES('business_setup',${JSON.stringify(value)}::jsonb,${ctx.actor}) ON CONFLICT(key) DO UPDATE SET
      value=excluded.value,revision=workspace_settings.revision+1,updated_by=excluded.updated_by,updated_at=now() RETURNING revision`);
    await auditWorkspace(ctx,'business.settings_updated','workspace',undefined,{before:{revision:old.revision},after:{revision:saved.revision}});
    return {...value,revision:saved.revision,clinicConfigured:old.clinicConfigured};
  }));
  app.post(path+'/complete',handle(admins,async ctx=>{
    const input=finishSetupInput.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,14)`);
    const old=await read(ctx.tx);
    if(old.completedAt)return old;
    if(input.revision!==old.revision||!old.clinicConfigured)
      throw Conflict('Save the clinic profile and reload setup before finishing','WORKFLOW_CONFLICT');
    const completedAt=new Date().toISOString();
    const value={settings:old.settings,completedAt};
    const saved=await first<{revision:number}>(ctx.tx,sql`INSERT INTO priyopet_workspace.workspace_settings(key,value,updated_by)
      VALUES('business_setup',${JSON.stringify(value)}::jsonb,${ctx.actor}) ON CONFLICT(key) DO UPDATE SET
      value=excluded.value,revision=workspace_settings.revision+1,updated_by=excluded.updated_by,updated_at=now() RETURNING revision`);
    await auditWorkspace(ctx,'business.setup_completed','workspace');
    return {...value,revision:saved.revision,clinicConfigured:true};
  }));
}

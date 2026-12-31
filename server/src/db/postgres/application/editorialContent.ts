import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict } from '../../../errors/httpErrors.js';
import { objectId } from '../../../validators/primitives.js';
import { assetScope,lockAssetReferences } from '../assets/lifecycle.js';
import { b2PublicProvider,localPublicProvider } from '../assets/providerNames.js';
import type { Scope } from '../commerce/repository.js';
import { auditWorkspace,pagination,readWorkspaceRecord,saveWorkspaceRecord,uuid,type WorkspaceHandler } from './workspaceSupport.js';

const key='editorial_content';
const kind=z.enum(['category','campaign','doctor']);
type Kind=z.infer<typeof kind>;
const copy=z.object({en:z.string().trim().max(400),bn:z.string().trim().max(400)}).strict();
const homepage=z.object({heading:copy,description:copy,heroImage:uuid.nullable()}).strict();
const placement=z.object({kind,target:objectId,asset:uuid}).strict();
const content=z.object({homepage,placements:z.array(placement).max(250)}).strict();
const defaults:z.infer<typeof content>={homepage:{heading:{en:'',bn:''},description:{en:'',bn:''},heroImage:null},placements:[]};
export const editorialTargets=pagination.extend({kind,limit:z.coerce.number().int().min(1).max(50).default(20)});
export const saveHomepage=z.object({revision:z.number().int().nonnegative(),homepage}).strict();
export const savePlacement=z.object({revision:z.number().int().nonnegative(),kind,target:objectId,asset:uuid.nullable()}).strict();
type Target={id:string;name:string;slug?:string;specialty?:string};
type PublicAsset={id:string;provider:string;owner:string|null};

function targetSource(kind:Kind) {
  if(kind==='category')return {fields:sql`public_id AS id,name,slug,NULL::text AS specialty`,
    table:sql`priyopet_commerce.categories`,scope:sql`active AND archived_at IS NULL`};
  if(kind==='campaign')return {fields:sql`public_id AS id,title AS name,slug,NULL::text AS specialty`,
    table:sql`priyopet_campaign.campaigns`,scope:sql`active`};
  return {fields:sql`a.public_id AS id,a.name,NULL::text AS slug,d.specialty`,
    table:sql`priyopet_identity.accounts a LEFT JOIN priyopet_workspace.doctor_profiles d ON d.account_id=a.id`,
    scope:sql`a.active AND a.archived_at IS NULL AND a.realm='staff' AND a.staff_role='doctor'`};
}

async function availableAssets(tx:Scope,ids:readonly string[]) {
  if(!ids.length)return new Map<string,PublicAsset>();
  const records=await tx.db.execute<PublicAsset>(sql`SELECT provider_key AS id,provider,uploaded_by AS owner
    FROM priyopet_files.assets WHERE provider IN (${localPublicProvider},${b2PublicProvider})
      AND state='Available' AND ownership='attested' AND visibility='public' AND purpose='product'
      AND provider_key IN (${sql.join([...new Set(ids)].map(id=>sql`${id}`),sql`, `)})`);
  return new Map(records.rows.map(row=>[row.id,row]));
}

function assetUrl(asset:PublicAsset|undefined) {
  return asset?`/api/files/${asset.provider===b2PublicProvider?'b2-images':'product-images'}/${asset.id}`:null;
}

export function readEditorialSettings(tx:Scope) {
  return readWorkspaceRecord(tx,key,content,defaults);
}

export async function publicEditorialContent(tx:Scope) {
  const {value}=await readEditorialSettings(tx);
  const media=await availableAssets(tx,[...(value.homepage.heroImage?[value.homepage.heroImage]:[]),...value.placements.map(row=>row.asset)]);
  const placements=[];
  for(const domain of kind.options){
    const rows=value.placements.filter(row=>row.kind===domain&&media.has(row.asset));
    if(!rows.length)continue;
    const source=targetSource(domain);
    const targets=await tx.db.execute<Target>(sql`SELECT * FROM (SELECT ${source.fields} FROM ${source.table} WHERE ${source.scope}
      ${domain==='doctor'?sql`AND d.published`:sql``}) AS active
      WHERE id IN (${sql.join(rows.map(row=>sql`${row.target}`),sql`, `)}) ORDER BY name,id`);
    const byTarget=new Map(rows.map(row=>[row.target,row.asset]));
    for(const row of targets.rows)placements.push({kind:domain,id:row.id,name:row.name,slug:row.slug,specialty:row.specialty,image:assetUrl(media.get(byTarget.get(row.id)!))!});
  }
  return {heading:value.homepage.heading,description:value.homepage.description,heroImage:assetUrl(media.get(value.homepage.heroImage??'')),placements};
}

export function mountEditorialContent(app:Express,api:string,handle:WorkspaceHandler) {
  const admin=['admin','superadmin'] as const;
  const path=api+'/settings/editorial';
  app.get(path,handle(admin,({tx})=>readEditorialSettings(tx)));
  app.get(path+'/targets',handle(admin,async({tx,req})=>{
    const p=editorialTargets.parse(req.query);
    const source=targetSource(p.kind);
    const search=p.search?.replace(/[\\%_]/g,value=>'\\'+value);
    const rows=await tx.db.execute<Target>(sql`SELECT * FROM (SELECT ${source.fields} FROM ${source.table} WHERE ${source.scope}) AS active
      WHERE ${search?sql`name ILIKE ${'%'+search+'%'}`:sql`TRUE`} ORDER BY name,id
      LIMIT ${p.limit+1} OFFSET ${(p.page-1)*p.limit}`);
    return {items:rows.rows.slice(0,p.limit),hasMore:rows.rows.length>p.limit};
  }));
  app.patch(path+'/homepage',handle(admin,async ctx=>{
    const input=saveHomepage.parse(ctx.req.body);
    await lockAssetReferences(assetScope(ctx.tx));
    const {value}=await readEditorialSettings(ctx.tx);
    if(input.homepage.heroImage){
      const asset=(await availableAssets(ctx.tx,[input.homepage.heroImage])).get(input.homepage.heroImage);
      if(!asset||(input.homepage.heroImage!==value.homepage.heroImage&&asset.owner!==ctx.actor))
        throw Conflict('Upload an available public image through this account','WORKFLOW_CONFLICT');
    }
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,{...value,homepage:input.homepage});
    await auditWorkspace(ctx,'editorial.homepage_updated','workspace',undefined,{before:value.homepage,after:input.homepage});
    return saved;
  }));
  app.patch(path+'/placement',handle(admin,async ctx=>{
    const input=savePlacement.parse(ctx.req.body);
    await lockAssetReferences(assetScope(ctx.tx));
    const {value}=await readEditorialSettings(ctx.tx);
    const previous=value.placements.find(row=>row.kind===input.kind&&row.target===input.target);
    if(input.asset){
      const source=targetSource(input.kind);
      const match=await ctx.tx.db.execute(sql`SELECT 1 FROM (SELECT ${source.fields} FROM ${source.table} WHERE ${source.scope}) AS active WHERE id=${input.target}`);
      if(!match.rows.length)throw Conflict('The selected listing is unavailable','WORKFLOW_CONFLICT');
      const asset=(await availableAssets(ctx.tx,[input.asset])).get(input.asset);
      if(!asset||(input.asset!==previous?.asset&&asset.owner!==ctx.actor))
        throw Conflict('Upload an available public image through this account','WORKFLOW_CONFLICT');
    }
    const placements=value.placements.filter(row=>row!==previous);
    if(input.asset)placements.push({kind:input.kind,target:input.target,asset:input.asset});
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,content.parse({...value,placements}));
    await auditWorkspace(ctx,'editorial.placement_updated','workspace',undefined,{before:previous,after:input});
    return saved;
  }));
}

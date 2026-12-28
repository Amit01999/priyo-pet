import { readFile,realpath,stat } from 'node:fs/promises';
import {resolve} from 'node:path';
import type {Express,Router} from 'express';
import {asyncHandler} from '../../../middlewares/asyncHandler.js';
import { addWorkspaceOperations } from './openapiWorkspace.js';
import { applyValidatedRequestContracts } from './openapiInputs.js';
import { addLegacyResponses } from './openapiLegacyResponses.js';

type Endpoint = {
  id:string; method:string; path:string; module:string; authentication:string; authorization:string;
  pathParameters:string[]; query:string; body:string; response:string; successStatus:number; errors:number[];
};

const source = new URL('../../../../../docs/upgrade/phase-03b-06a/api-contracts.json',import.meta.url);
export async function loadOpenApi() {
  return createOpenApi(JSON.parse(await readFile(source,'utf8')) as {endpoints:Endpoint[]});
}

function createOpenApi(inventory:{endpoints:Endpoint[]}) {
const paths:Record<string,Record<string,unknown>>={};

function schemaRef(name:string){return { $ref:'#/components/schemas/'+name };}
function security(endpoint:Endpoint) {
  const auth=endpoint.authentication;
  if(auth==='staff'||auth==='customer') return [{BearerSession:[]}];
  if(auth.includes('cookie-write')) return [];
  if(auth.includes('staff-cookie'))return [{StaffRefresh:[]},{StaffSecureRefresh:[]}];
  if(auth.includes('customer-cookie'))return [{CustomerRefresh:[]},{CustomerSecureRefresh:[]}];
  return [];
}
for(const endpoint of inventory.endpoints){
  const path=endpoint.path.replace(/:([A-Za-z_][\da-zA-Z_]*)/g,'{$1}');
  const params=[...(endpoint.path.matchAll(/:([\w]+)/g))].map((match)=>({name:match[1],in:'path',required:true,schema:{type:'string'}}));
  const contentTypes=endpoint.path.endsWith('.pdf')?['application/pdf']:
    endpoint.path.endsWith('/export')?['text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']:['application/json'];
  const responses:Record<string,unknown>={ [endpoint.successStatus]:{description:endpoint.response,
    content:Object.fromEntries(contentTypes.map(type=>[type,{schema:type==='application/json'?schemaRef('Success'):{type:'string',format:'binary'}}])) }};
  for(const code of endpoint.errors) if(code!==endpoint.successStatus) responses[code]={description:'Error response',
    content:{'application/json':{schema:schemaRef('Error')}}};
  paths[path]??={};
  paths[path][endpoint.method.toLowerCase()]={
    operationId:endpoint.id, tags:[endpoint.module], description:endpoint.authorization, parameters:params,
    security:security(endpoint),responses,'x-priyopet-query-contract':endpoint.query,'x-priyopet-body-contract':endpoint.body,
    ...(endpoint.body==='None' ? {} : {requestBody:{description:endpoint.body,content:endpoint.path.endsWith('/upload-image')?
      {'multipart/form-data':{schema:{type:'object',required:['image'],properties:{image:{type:'string',format:'binary'}}}}}:
      {'application/json':{schema:{type:'object'}}}}}),
  };
}
addWorkspaceOperations(paths);
const customerLocaleSchema={type:'string',enum:['bn-BD','en-BD']};
const identifier={type:'string',pattern:'^[a-f0-9]{24}$'};
const dateTime={type:'string',format:'date-time'};
const minorValue={type:'string',pattern:'^\\d+$'};
paths['/api/customer/account-export']={get:{operationId:'customer.shopAccountExport',tags:['customer'],security:[{BearerSession:[]}],
  description:'Exports the authenticated customer’s shop profile and at most 100 order summaries. Use next as after for the following page.',
  'x-priyopet-request-source':'runtime-validator','x-priyopet-response-source':'explicit-fields',
  parameters:[{name:'after',in:'query',required:false,schema:identifier}],responses:{
    200:{description:'One page of customer-owned shop account data',content:{'application/json':{schema:{type:'object',required:['success','data'],properties:{
      success:{type:'boolean',enum:[true]},data:{type:'object',required:['scope','currency','amountUnit','profile','orders','next'],properties:{
        scope:{type:'string',enum:['shop-account-and-order-summary']},currency:{type:'string',enum:['BDT']},amountUnit:{type:'string',enum:['poisha']},
        profile:{type:'object',properties:{name:{type:'string'},email:{type:'string',format:'email'},phone:{type:'string',nullable:true},
          address:{type:'string',nullable:true},district:{type:'string',nullable:true},preferred_locale:{...customerLocaleSchema,nullable:true},created_at:dateTime}},
        orders:{type:'array',maxItems:100,items:{type:'object',properties:{reference:identifier,order_number:{type:'string'},status:{type:'string'},
          subtotal_minor:minorValue,delivery_minor:minorValue,total_minor:minorValue,created_at:{...dateTime,nullable:true},payment_status:{type:'string',nullable:true}}}},
        next:{...identifier,nullable:true},
      }},
    }}}}},
    ...Object.fromEntries([400,401,403,503].map(code=>[code,{description:'Error response',content:{'application/json':{schema:schemaRef('Error')}}}])),
  },
}};
paths['/api/customer/preferences/locale']=Object.fromEntries(['get','patch'].map(method=>[method,{
  operationId:method==='get'?'customer.readLocale':'customer.updateLocale',
  tags:['customer'],security:[{BearerSession:[]}],
  description:'Read or update the current customer account language. The request never selects another account.',
  'x-priyopet-response-source':'explicit-fields',
  ...(method==='patch'?{'x-priyopet-request-source':'runtime-validator',requestBody:{required:true,
    content:{'application/json':{schema:{type:'object',additionalProperties:false,required:['locale'],properties:{locale:customerLocaleSchema}}}}}}:{}),
  responses:{200:{description:'Saved account language',content:{'application/json':{schema:{type:'object',required:['success','data'],
    properties:{success:{type:'boolean',enum:[true]},data:{type:'object',required:['locale'],properties:{locale:
      method==='get'?{...customerLocaleSchema,enum:['bn-BD','en-BD',null],nullable:true}:customerLocaleSchema}}}}}}},
    ...Object.fromEntries([400,401,403,503].map(code=>[code,{description:'Error response',content:{'application/json':{schema:schemaRef('Error')}}}]))},
}]));
applyValidatedRequestContracts(paths);
addLegacyResponses(paths);
return {
  openapi:'3.0.3',info:{title:'PriyoPet PostgreSQL API',version:'isolated-development',
    description:'Uses the isolated route inventory, shared request validators and explicit response types. Coverage metadata distinguishes runtime-derived requests from inventory entries.'},
  paths,components:{securitySchemes:{
    BearerSession:{type:'http',scheme:'bearer',bearerFormat:'JWT'},
    WorkerBearer:{type:'http',scheme:'bearer',description:'Separate, environment-scoped worker credential'},
    StaffRefresh:{type:'apiKey',in:'cookie',name:'priyoPgStaffRefresh'},CustomerRefresh:{type:'apiKey',in:'cookie',name:'priyoPgCustomerRefresh'},
    StaffSecureRefresh:{type:'apiKey',in:'cookie',name:'__Secure-priyoPgStaffRefresh'},
    CustomerSecureRefresh:{type:'apiKey',in:'cookie',name:'__Secure-priyoPgCustomerRefresh'},
  },schemas:{
    Success:{type:'object',required:['success'],properties:{success:{type:'boolean',enum:[true]},message:{type:'string'},data:{}}},
    Error:{type:'object',required:['success','message','errorCode'],properties:{success:{type:'boolean',enum:[false]},message:{type:'string'},errorCode:{type:'string'},
      errors:{type:'object',additionalProperties:{type:'array',items:{type:'string'}}}}},
  }},
};
}

type Stack={stack?:Array<{route?:{path?:unknown;methods?:Record<string,boolean>}}>};
type Route={method:string;path:string};
export function directRoutes(router:Router,prefix=''):Route[] {
  return ((router as unknown as Stack).stack??[]).flatMap(({route})=>{
    if(typeof route?.path!=='string')return [];
    const path=(prefix+route.path).replace(/:([\w]+)/g,'{$1}');
    return Object.keys(route.methods??{}).map(method=>({method,path}));
  });
}

function escape(value:string) {
  return value.replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]??''));
}

export function mountLocalOpenApi(app:Express,nested:readonly Route[],bundleDirectory?:string) {
  const direct=directRoutes((app as unknown as {_router:Router})._router);
  const registered=[...direct,...nested].filter(route=>route.path.startsWith('/api/'));
  let cached:(Awaited<ReturnType<typeof loadOpenApi>>&{
    'x-priyopet-contract-coverage':{operations:number;validatedRequests:number;explicitResponses:number;inventoryOnly:number};
  })|undefined;
  async function catalogue() {
    if(cached)return cached;
    const spec=await loadOpenApi();
    const resulting:typeof spec.paths={};
    const coverage={operations:0,validatedRequests:0,explicitResponses:0,inventoryOnly:0};
    for(const {method,path} of registered) {
      if(resulting[path]?.[method])continue;
      const existing=spec.paths[path]?.[method] as Record<string,unknown>|undefined;
      const validated=existing?.['x-priyopet-request-source']==='runtime-validator';
      const response=existing?.['x-priyopet-response-source']==='explicit-fields';
      coverage.operations++;
      if(validated)coverage.validatedRequests++;
      if(response)coverage.explicitResponses++;
      if(!validated&&!response)coverage.inventoryOnly++;
      resulting[path]??={};
      resulting[path][method]=existing?{...existing,'x-priyopet-contract-status':validated&&response?'request-and-response-fields':
        validated?'validated-request-fields':response?'explicit-response-fields':'inventory-only'}:{
        operationId:method+'-'+path.replace(/[^a-zA-Z0-9]+/g,'-'),
        description:'Registered in the isolated application. Field-level contract is pending.',
        'x-priyopet-contract-status':'inventory-only',
        parameters:Array.from(path.matchAll(/\{([\w]+)\}/g),([,name])=>({name,in:'path',required:true,schema:{type:'string'}})),
        responses:{default:{description:'See runtime contract pending field documentation'}},
      };
    }
    cached={...spec,paths:resulting,'x-priyopet-contract-coverage':coverage};
    return cached;
  }
  const assets=['swagger-ui-bundle.js','swagger-ui.css'] as const;
  const bundle=bundleDirectory?realpath(bundleDirectory).then(async root=>{
    for(const name of assets){
      const file=resolve(root,name);
      if((await realpath(file))!==file||!(await stat(file)).isFile())throw new Error('Invalid local Swagger UI asset');
    }
    return root;
  }).catch(()=>null):Promise.resolve(null);

  app.get('/api/openapi.json',asyncHandler(async (_req,res)=>{
    res.set('Cache-Control','no-store').json(await catalogue());
  }));
  for(const name of assets)app.get('/api/docs/'+name,asyncHandler(async (_req,res)=>{
    const root=await bundle;
    if(!root){res.sendStatus(404);return;}
    res.set('Cache-Control','no-store').sendFile(name,{root,dotfiles:'deny'});
  }));
  app.get('/api/docs/initialize.js',(_req,res)=>{
    res.type('application/javascript').send("window.addEventListener('DOMContentLoaded',()=>{window.SwaggerUIBundle({url:'/api/openapi.json',dom_id:'#swagger-ui',supportedSubmitMethods:[],persistAuthorization:false,validatorUrl:null});});");
  });
  app.get('/api/docs',asyncHandler(async (_req,res)=>{
    const root=await bundle;
    const title='<title>PriyoPet API documentation</title>';
    if(root){
      res.type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8">'+title+
        '<link rel="stylesheet" href="/api/docs/swagger-ui.css"><script src="/api/docs/swagger-ui-bundle.js" defer></script>'+
        '<script src="/api/docs/initialize.js" defer></script></head><body><main id="swagger-ui"></main></body></html>');
      return;
    }
    const spec=await catalogue();
    const rows=Object.entries(spec.paths).sort(([a],[b])=>a.localeCompare(b)).flatMap(([path,entries])=>
      Object.entries(entries).map(([method,entry])=>`<tr><td>${escape(method.toUpperCase())}</td><td><code>${escape(path)}</code></td><td>${
        escape(String((entry as {description?:string}).description??'See OpenAPI'))}</td></tr>`));
    res.type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8">'+title+
      '</head><body><main><h1>PriyoPet API documentation</h1><p><a href="/api/openapi.json">OpenAPI JSON</a></p>'+
      '<table><thead><tr><th>Method</th><th>Path</th><th>Contract</th></tr></thead><tbody>'+rows.join('')+
      '</tbody></table></main></body></html>');
  }));
}

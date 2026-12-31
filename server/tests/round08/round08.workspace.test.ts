import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Express } from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openPostgres } from '../../src/db/postgres/client.js';
import { migrateIdentity } from '../../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../../src/db/postgres/campaign/migrate.js';
import { migrateWorkspace } from '../../src/db/postgres/workspaceMigrations.js';
import { createPostgresIdentityRepository } from '../../src/db/postgres/identity/repository.js';
import { createIdentityService } from '../../src/db/postgres/identity/service.js';
import { postgresCommerceRepository } from '../../src/db/postgres/commerce/repository.js';
import { createPostgresApplication } from '../../src/db/postgres/application/app.js';
import { dispatchWorkspaceJob, type MessageTransport } from '../../src/db/postgres/application/business.js';
import { recordWhatsAppCallback } from '../../src/db/postgres/application/messageTransports.js';
import { dispatchInventoryDigest, queueInventoryDigests } from '../../src/db/postgres/application/inventoryDigest.js';
import { appointmentNoticeAllowed, queueAppointmentNotice, reconcileExpiredClaims } from '../../src/db/postgres/application/communicationQueue.js';
import { describePrivateFiles } from '../../scripts/private-backup-manifest.js';
import { submission } from '../postgres/salesFixture.js';
import { serverlessMaintenance } from '../../src/db/postgres/application/serverlessMaintenance.js';

// These switches apply only to the Vitest worker after the dedicated database
// identity has been checked. No process is started with a live provider.
const policies = ['STOCK_POSTING','FINANCE_POSTING','CASH_POLICY','DISCOUNT_POLICY','REFUND_POLICY',
  'REFUND_ALLOCATION','RETURN_DISPOSITION','PRESCRIPTION_DISPENSE','DOSE_POLICY','ALERT_POLICY',
  'REGIMEN_POLICY','REMINDER_POLICY','TEMPLATE_POLICY','SHARED_STOCK','WEB_RETURNS'];
const run = randomUUID().slice(0,8);
const password = randomBytes(24).toString('hex')+'Aa9!';
const origin='http://127.0.0.1:5176';
const day=(offset=0)=>new Date(Date.now()+offset*86400000+21600000).toISOString().slice(0,10);
const interval=(start:string,end:string)=>({startsAt:day()+'T'+start+':00+06:00',endsAt:day()+'T'+end+':00+06:00'});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJX0AAAAASUVORK5CYII=','base64');
type Role='superadmin'|'admin'|'doctor'|'reviewer'|'manager'|'receptionist'|'desk'|'customer';
const tokens=new Map<Role,string>();
let app:Express;
let httpsApp:Express;
let conditionalApp:Express;
let connection:Awaited<ReturnType<typeof openPostgres>>;
let repo:ReturnType<typeof postgresCommerceRepository>;
let doctorId:string,reviewerId:string,clientId:string,petId:string,visitId:string,medicineId:string,rxId:string;
let invoiceId:string,earlyLot:string,lateLot:string,receiptId:string;
const workspace='/api/workspace';
const shop='/api/admin/shop';
const orders='/api/customer/orders';
const locale='/api/customer/preferences/locale';
const call=(role:Role,method:'get'|'post'|'patch'|'delete',path:string,body?:object)=>{
  const req=request(app)[method](path.startsWith('/api/')?path:workspace+path)
    .set('Authorization','Bearer '+tokens.get(role)).set('Origin',origin);
  return body?req.send(body):req;
};
async function data(role:Role,method:'get'|'post'|'patch',path:string,body?:object,status=method==='post'?201:200){
  const res=await call(role,method,path,body);
  expect(res.status,method+' '+path+' '+res.body?.message).toEqual(status);
  return res.body.data;
}

it('persists a customer language across sessions without sharing it with staff or another account', async()=>{
  const credentials={email:`locale.${run}@example.test`,password};
  const registration=await request(app).post('/api/customer/auth/register').send({name:'Locale Fixture',...credentials}).expect(201);
  const first=registration.body.data.accessToken;
  await request(app).get(locale).set('Authorization',`Bearer ${first}`).expect(200).expect(({body})=>expect(body.data.locale).toBeNull());
  await request(app).patch(locale).set('Authorization',`Bearer ${first}`).send({locale:'en-BD'}).expect(200);
  await request(app).patch(locale).set('Authorization',`Bearer ${first}`).send({locale:'invalid'}).expect(400);
  const login=await request(app).post('/api/customer/auth/login').send(credentials).expect(200);
  await request(app).get(locale).set('Authorization',`Bearer ${login.body.data.accessToken}`).expect(200)
    .expect(({body})=>expect(body.data.locale).toBe('en-BD'));
  await call('customer','get',locale).expect(200).expect(({body})=>expect(body.data.locale).toBeNull());
  await call('admin','get',locale).expect(401);
});

it('shows only erasure dependency indicators and keeps linked clinical and financial history outside minimization',async()=>{
  const {id}=await data('receptionist','post','/clients',{name:'Privacy fixture '+run,phone:'01700225577'});
  await data('receptionist','post','/clients/'+id+'/pets',{name:'Fixture pet',species:'Synthetic species',sex:'unknown'});
  const privacy=await data('receptionist','post','/clients/'+id+'/data-requests',{kind:'erasure'});
  const path='/data-requests/'+privacy.id;
  await call('receptionist','get',path+'/disposition').expect(403);
  await call('customer','get',path+'/disposition').expect(401);
  expect(await data('admin','get',path+'/disposition')).toEqual({constraints:{linked_account:false,pet_history:true,
    billing_history:false,identity_review:false,delivery_review:false},policyApproved:false,ready:false});
  await call('superadmin','post',path+'/minimize',{confirmed:true}).expect(403);
  vi.stubEnv('PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED','1');
  vi.stubEnv('PRIYOPET_SQL_CONTACT_MINIMIZATION_APPROVED','1');
  try{
    await data('admin','post',path+'/review',{status:'approved',note:'Synthetic review',identityChecked:true},200);
    expect(await data('superadmin','get',path+'/disposition')).toMatchObject({policyApproved:true,ready:false});
    await call('superadmin','post',path+'/minimize',{confirmed:true}).expect(409);
    const preserved=await connection.pool.query('SELECT archived_at FROM priyopet_workspace.clients WHERE id=$1',[id]);
    expect(preserved.rows[0].archived_at).toBeNull();
    const audited=await connection.pool.query("SELECT count(*)::int AS n FROM priyopet_workspace.audit WHERE action='data_request.disposition_viewed' AND resource_id=$1",[privacy.id]);
    expect(audited.rows[0].n).toBe(2);
  }finally{
    vi.stubEnv('PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED','0');
    vi.stubEnv('PRIYOPET_SQL_CONTACT_MINIMIZATION_APPROVED','0');
  }
});
beforeAll(async()=>{
  connection=await openPostgres('test');
  const {pool}=connection;
  // Never run policy fixtures against a shared or previously populated database.
  const check=await pool.query("SELECT current_setting('port') AS port,to_regclass('priyopet_workspace.clients') AS prior,to_regclass('round08_fixture.runs') AS marker");
  if(check.rows[0].port!=='55434'||(check.rows[0].prior&&!check.rows[0].marker))throw new Error('Use the dedicated Round 8 integration cluster on 55434');
  await pool.query('CREATE SCHEMA IF NOT EXISTS round08_fixture');
  await pool.query('CREATE TABLE IF NOT EXISTS round08_fixture.runs(id text PRIMARY KEY)');
  await pool.query('INSERT INTO round08_fixture.runs(id) VALUES($1)',[run]);
  await migrate(connection.db,{migrationsFolder:fileURLToPath(new URL('../../drizzle/',import.meta.url))});
  await migrateIdentity(pool);
  await migrateCommerce(pool);
  await migrateSales(pool);
  await migrateCampaign(pool);
  await migrateWorkspace(pool);
  await migrateWorkspace(pool);
  expect((await pool.query('SELECT count(*)::int AS count FROM priyopet_workspace.schema_versions')).rows[0].count).toBeGreaterThanOrEqual(32);
  for(const policy of policies)vi.stubEnv('PRIYOPET_SQL_'+policy+'_APPROVED','1');
  vi.stubEnv('PRIYOPET_SQL_QR_AUDIENCE','minimal-public');
  vi.stubEnv('PRIYOPET_SQL_COMMISSION_BASIS','issued_service_net');
  vi.stubEnv('PRIYOPET_SQL_DOCUMENT_POLICY',JSON.stringify({laboratory:{maxBytes:20000,types:['application/pdf']}}));
  const repository=createPostgresIdentityRepository(pool);
  const auth=createIdentityService(repository,{accessKey:randomBytes(32),mfaEncryptionKey:randomBytes(32)},{workspaceStaff:true});
  repo=postgresCommerceRepository(pool);
  app=createPostgresApplication({identity:{auth,repository},repository:repo,origin,ready:async()=>true,merchant:'01700000000',documentation:{}});
  conditionalApp=createPostgresApplication({identity:{auth,repository},repository:repo,origin,ready:async()=>true,documentation:{},
    whatsappReceiver:{phoneNumberId:'1000001',verifyToken:'x'.repeat(32),webhookSecret:'y'.repeat(32)},smsReceiverSecret:'z'.repeat(32),
    privateUploads: {} as NonNullable<Parameters<typeof createPostgresApplication>[0]['privateUploads']>,
    scheduled:serverlessMaintenance(repo,'fixture-only'),delivery:serverlessMaintenance(repo,'fixture-only')});
  httpsApp=createPostgresApplication({identity:{auth,repository},repository:repo,origin:'https://clinic.example.org',
    ready:async()=>true,httpsProxy:true});
  const email=(role:Role)=>role+'.'+run+'@example.test';
  async function login(role:Role){
    const realm=role==='customer'?'customer':'admin';
    const res=await request(app).post('/api/'+realm+'/auth/login').send({email:email(role),password}).expect(200);
    tokens.set(role,res.body.data.accessToken);
    return res.body.data[realm].id;
  }
  await auth.provisionStaff({name:'Fixture Superadmin',email:email('superadmin'),password,role:'superadmin'});
  await login('superadmin');
  for(const role of ['admin','manager','doctor','reviewer','receptionist','desk'] as const){
    const assigned=role==='reviewer'?'doctor':role==='desk'?'receptionist':role;
    await data('superadmin','post','/staff',{name:'Fixture '+role+' '+run,email:email(role),password,role:assigned});
    const id=await login(role);
    if(role==='doctor')doctorId=id;
    if(role==='reviewer')reviewerId=id;
  }
  await auth.registerCustomer({name:'Fixture Customer',email:email('customer'),password});
  await login('customer');
},120000);
afterAll(async()=>{
  vi.unstubAllEnvs();
  await connection?.close();
});

it('keeps customer, staff and origin boundaries and denies financial reports and costs to reception',async()=>{
  await call('customer','get','/clients').expect(401);
  await call('doctor','get','/clients').expect(403);
  await call('manager','get',shop+'/products').expect(403);
  await call('admin','get','/api/customer/cart').expect(401);
  await call('receptionist','get','/lots').expect(403);
  await call('receptionist','get','/reports/daily-finance?from='+day()+'&to='+day()).expect(403);
  await request(app).get('/api/health').set('Origin','https://untrusted.example.test').expect(403);
  await request(app).get('/api/health').expect('X-Content-Type-Options','nosniff').expect(200);
  await call('admin','get','/audit/1').expect(403);
});

it('publishes clinic settings with revision checks and restricts merchant instructions to superadmins',async()=>{
  const pool=connection.pool;
  const keys=['business_setup','clinic_profile'];
  const original=(await pool.query('SELECT * FROM priyopet_workspace.workspace_settings WHERE key=ANY($1)',[keys])).rows;
  try {
    const path='/settings/business';
    await call('customer','get',path).expect(401);
    await call('receptionist','get',path).expect(403);
    const existing=await data('admin','get',path);
    const clinic=await data('admin','get','/settings/clinic-profile');
    const profile={displayName:'Synthetic Clinic',phone:'01700000000',email:'clinic@example.test',address:'Fixture address',documentFooter:''};
    await data('admin','patch','/settings/clinic-profile',{revision:clinic.revision,profile});
    const settings={...existing.settings,shop:{mode:'manual',merchant:'01800000000',qrId:null,qrVerified:false},
      website:{published:true,logoId:null,hoursEn:'Test hours',hoursBn:'পরীক্ষার সময়'}};
    await call('admin','patch',path,{revision:existing.revision,settings}).expect(403);
    const saved=await data('superadmin','patch',path,{revision:existing.revision,settings});
    await call('superadmin','patch',path,{revision:existing.revision,settings}).expect(409);
    await request(app).get('/api/public/business-profile').expect(200)
      .expect(({body})=>expect(body.data).toMatchObject({displayName:profile.displayName,hoursBn:settings.website.hoursBn}));
    await request(app).get('/api/public/shop/payment-info').expect(200)
      .expect(({body})=>expect(body.data.bkashNumber).toBe('01800000000'));
    const complete=await data('superadmin','post',path+'/complete',{revision:saved.revision,reviewed:true},200);
    expect(complete.completedAt).toBeTruthy();
  } finally {
    await pool.query('DELETE FROM priyopet_workspace.workspace_settings WHERE key=ANY($1)',[keys]);
    for(const row of original)await pool.query(`INSERT INTO priyopet_workspace.workspace_settings(key,value,revision,updated_by,updated_at)
      VALUES($1,$2::jsonb,$3,$4,$5)`,[row.key,JSON.stringify(row.value),row.revision,row.updated_by,row.updated_at]);
  }
});

it('requires HTTPS at the reverse-proxy boundary and scopes the released refresh cookie',async()=>{
  await request(httpsApp).get('/api/health').expect(400);
  await request(httpsApp).get('/api/health').set('X-Forwarded-Proto','https').expect(200);
  await request(httpsApp).get('/api/docs').set('X-Forwarded-Proto','https').expect(404);
  const headers={Origin:'https://clinic.example.org','X-Forwarded-Proto':'https'};
  const res=await request(httpsApp).post('/api/customer/auth/login').set(headers)
    .send({email:'customer.'+run+'@example.test',password}).expect(200);
  const cookies=res.headers['set-cookie'] as unknown as string[];
  expect(cookies).toHaveLength(1);
  expect(cookies[0]).toMatch(/^__Secure-priyoPgCustomerRefresh=.*Path=\/api\/customer\/auth;.*HttpOnly; Secure; SameSite=Lax$/);
});

it('documents successful responses for every mounted operation and preserves campaign export filters',async()=>{
  const {body:spec}=await request(app).get('/api/openapi.json').expect(200);
  const coverage=spec['x-priyopet-contract-coverage'];
  expect(coverage.operations).toBeGreaterThanOrEqual(247);
  expect(coverage.explicitResponses).toBe(coverage.operations);
  expect(coverage.inventoryOnly).toBe(0);

  const campaignExport=spec.paths['/api/admin/campaigns/{slug}/appointments/export'].get;
  expect(campaignExport.parameters).toEqual(expect.arrayContaining([
    expect.objectContaining({name:'slug',in:'path',required:true}),
    expect.objectContaining({name:'format',in:'query',schema:expect.objectContaining({enum:['csv','xlsx']})}),
    expect.objectContaining({name:'search',in:'query'}),
  ]));
  expect(Object.keys(campaignExport.responses['200'].content).sort()).toEqual([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv',
  ]);
  expect(campaignExport.responses['200'].headers['Content-Disposition'].schema.type).toBe('string');
  expect(spec.paths['/api/admin/shop/customers/{id}'].get.responses['200'].content['application/json'].schema.properties.data.required)
    .toEqual(expect.arrayContaining(['customer','stats','recentOrders','orderPage','orderPages']));
});

it('publishes conditional provider, worker and attachment contracts only when their routes are mounted',async()=>{
  const {body:normal}=await request(app).get('/api/openapi.json').expect(200);
  expect(normal.paths['/api/providers/whatsapp/webhook']).toBeUndefined();
  expect(normal.paths['/api/internal/delivery']).toBeUndefined();
  const {body}=await request(conditionalApp).get('/api/openapi.json').expect(200);
  const coverage=body['x-priyopet-contract-coverage'];
  expect(coverage.explicitResponses).toBe(coverage.operations);
  expect(coverage.inventoryOnly).toBe(0);
  expect(body.paths['/api/providers/whatsapp/webhook'].post.parameters).toContainEqual(expect.objectContaining({
    name:'x-hub-signature-256',in:'header',required:true,
  }));
  expect(body.paths['/api/internal/delivery'].get.security).toEqual([{WorkerBearer:[]}]);
  expect(body.paths['/api/internal/delivery'].get.responses['202']).toBeDefined();
  const file=body.paths['/api/workspace/visits/{id}/files'].post.requestBody.content['multipart/form-data'].schema;
  expect(file.required).toEqual(expect.arrayContaining(['file','kind']));
  expect(file.properties.file.format).toBe('binary');
  const invoice=body.paths['/api/workspace/invoices'].post.requestBody.content['application/json'].schema;
  expect(invoice.properties.lines.items.anyOf).toHaveLength(4);
  expect(body.paths['/api/admin/shop/orders/{id}/returns/{returnId}'].post.parameters).toContainEqual(expect.objectContaining({
    name:'returnId',in:'path',required:true,schema:expect.objectContaining({format:'uuid'}),
  }));
  await request(conditionalApp).get('/api/internal/delivery').expect(401);
});

it('saves clinic branding with role and revision checks and keeps contact values out of audit snapshot data',async()=>{
  const settings=await data('admin','get','/settings/clinic-profile');
  const profile={displayName:'Synthetic clinic '+run,phone:'01700000000',email:'clinic@example.test',address:'Synthetic address',documentFooter:'Synthetic footer'};
  await call('receptionist','patch','/settings/clinic-profile',{revision:settings.revision,profile}).expect(403);
  await call('admin','patch','/settings/clinic-profile',{revision:settings.revision,profile:{...profile,phone:'invalid'}}).expect(400);
  const updated=await data('admin','patch','/settings/clinic-profile',{revision:settings.revision,profile});
  expect(updated.profile).toEqual(profile);
  await call('admin','patch','/settings/clinic-profile',{revision:settings.revision,profile}).expect(409);
  expect((await data('admin','get','/settings/clinic-profile')).profile).toEqual(profile);
  const {rows}=await connection.pool.query("SELECT after_state FROM priyopet_workspace.audit WHERE action='clinic_profile.updated' ORDER BY id DESC LIMIT 1");
  expect(rows[0].after_state).toEqual({revision:updated.revision});
});

it('keeps configurable medical document classes gated and validates limits and MIME types',async()=>{
  const path='/settings/medical-documents';
  const setting=await data('admin','get',path);
  const policy={revision:setting.revision,policies:{laboratory:{maxBytes:524288,types:['application/pdf']}}};
  await call('admin','patch',path,policy).expect(403);
  vi.stubEnv('PRIYOPET_SQL_MANAGED_DOCUMENT_POLICY_APPROVED','1');
  try{
    await call('receptionist','patch',path,policy).expect(403);
    await call('admin','patch',path,{...policy,policies:{xray:{maxBytes:17*1024*1024,types:['image/png']}}}).expect(400);
    await call('admin','patch',path,{...policy,policies:{laboratory:{maxBytes:1000,types:['text/html']}}}).expect(400);
    const saved=await data('admin','patch',path,policy);
    expect(saved.policies).toEqual(policy.policies);
    await call('admin','patch',path,policy).expect(409);
  } finally { delete process.env.PRIYOPET_SQL_MANAGED_DOCUMENT_POLICY_APPROVED; }
});

it('registers a family, warns on normalized duplicates and protects the private photo lifecycle',async()=>{
  const phone='0179'+String(Math.floor(Math.random()*1e7)).padStart(7,'0');
  const client=await data('receptionist','post','/clients',{name:'পরীক্ষা পরিবার '+run,phone,email:'guardian.'+run+'@example.test',
    pet:{name:'মিনি '+run,species:'Synthetic species',sex:'unknown',color:'Grey',intakeWarning:'Guardian-reported synthetic concern'}});
  clientId=client.id;
  petId=client.pet.id;
  const second=await data('receptionist','post','/clients/'+clientId+'/pets',{name:'Second pet',species:'Synthetic species',sex:'female'});
  expect(second.id).not.toBe(petId);
  const duplicate=await data('desk','post','/clients',{name:'Other household '+run,phone:'+88'+phone});
  expect(duplicate.duplicatePhone).toBe(true);
  expect(duplicate.id).not.toBe(clientId);
  const profile=await data('receptionist','get','/clients/'+clientId);
  expect(profile.client.shared_phone).toBe(true);
  const matches=await data('receptionist','get','/clients?samePhoneAs='+clientId);
  expect(matches.data.map((row:{id:string})=>row.id).sort()).toEqual([clientId,duplicate.id].sort());
  await call('customer','get','/clients?samePhoneAs='+clientId).expect(401);
  expect(profile.pets).toHaveLength(2);
  expect(profile.pets.find((p:{id:string})=>p.id===petId).intake_warning).toBe('Guardian-reported synthetic concern');
  const audited=await connection.pool.query(`SELECT actor,source,after_state FROM priyopet_workspace.audit
    WHERE resource_id=$1 AND resource_kind='priyopet_workspace.pets' AND action='database.insert'`,[petId]);
  expect(audited.rows).toEqual([expect.objectContaining({actor:expect.any(String),source:'staff',
    after_state:expect.objectContaining({id:petId,client_id:clientId})})]);
  expect(audited.rows[0].after_state).not.toHaveProperty('intake_warning');
  await expect(connection.pool.query('DELETE FROM priyopet_workspace.audit WHERE resource_id=$1',[petId])).rejects.toMatchObject({code:'55000'});
  await call('receptionist','patch','/pets/'+petId,{revision:0,intakeWarning:'Alter this report'}).expect(400);
  const path='/pets/'+petId+'/files';
  const upload=(content:Buffer,type='image/png')=>call('receptionist','post',path).field('kind','pet_photo')
    .field('caption','Synthetic photo').field('capturedOn',day()).attach('file',content,{filename:'sample.png',contentType:type});
  const photo=(await upload(png).expect(201)).body.data;
  await upload(png,'image/jpeg').expect(400);
  await upload(Buffer.alloc(5*1024*1024+1)).expect(400);
  await call('reviewer','get',path).expect(404);
  const file='/files/'+photo.id;
  const grant=await data('receptionist','post',file+'/grant',{},200);
  await call('desk','post',file+'/download',{token:grant.token}).expect(404);
  const res=await call('receptionist','post',file+'/download',{token:grant.token}).expect(200);
  expect(res.body).toEqual(png);
  await call('receptionist','post',file+'/download',{token:grant.token}).expect(404);
  expect(await data('receptionist','get',path)).toHaveLength(1);
  const secondPhoto=(await call('receptionist','post',path).field('kind','pet_photo')
    .field('caption','Second synthetic photo').field('capturedOn',day(-1))
    .attach('file',png,{filename:'second.png',contentType:'image/png'}).expect(201)).body.data;
  expect(secondPhoto.id).not.toBe(photo.id);
  const photoList=await data('receptionist','get',path);
  expect(photoList).toEqual(expect.arrayContaining([
    expect.objectContaining({id:photo.id,caption:'Synthetic photo',captured_on:day()}),
    expect.objectContaining({id:secondPhoto.id,caption:'Second synthetic photo',captured_on:day(-1)}),
  ]));
});

it('reviews and consumes a shared mobile exception once without linking distinct people or inheriting consent',async()=>{
  const {pool}=connection;
  const path='/shared-phone-reviews';
  const settingsPath='/settings/system';
  const prior=(await pool.query("SELECT * FROM priyopet_workspace.workspace_settings WHERE key='workspace'")).rows[0];
  const current=await data('superadmin','get',settingsPath);
  const phone='019'+String(parseInt(run,16)%100_000_000).padStart(8,'0');
  const otherNumber='016'+phone.slice(3);
  const applicant={name:'Separate family member '+run,phone};
  const opts={name:applicant.name,phone:'+88'+phone,evidenceReference:'Synthetic identity case '+run,evidenceChecked:true};
  const canonical='PRIYOPET_SQL_CANONICAL_CLIENT_PHONE_APPROVED';
  const shared='PRIYOPET_SQL_SHARED_CLIENT_PHONE_APPROVED';
  const oldCanonical=process.env[canonical],oldShared=process.env[shared];
  try{
    const holder=await data('receptionist','post','/clients',{name:'Shared number holder '+run,phone});
    await data('receptionist','post','/clients/'+holder.id+'/consent',{channel:'sms',purpose:'operational',allowed:true});
    process.env[canonical]='1';
    delete process.env[shared];
    await data('superadmin','patch',settingsPath,{revision:current.revision,settings:{...current.settings,clientPhonePolicy:'block-new'}});
    await call('receptionist','post','/clients',applicant).expect(409);
    const review=await data('receptionist','post',path,opts);
    await call('receptionist','post',path,opts).expect(409);
    const publicFields=await data('receptionist','get',path);
    expect(publicFields.items.find((row:{id:string})=>row.id===review.id)).not.toHaveProperty('evidence_reference');
    const other=await data('desk','get',path);
    expect(other.items.some((row:{id:string})=>row.id===review.id)).toBe(false);
    const admin=await data('admin','get',path);
    expect(admin.items.find((row:{id:string})=>row.id===review.id)).toMatchObject({holder_count:1,evidence_reference:opts.evidenceReference});
    const approve={decision:'approved',evidenceChecked:true};
    await call('manager','get',path).expect(403);
    await call('receptionist','post',path+'/'+review.id+'/decision',approve).expect(403);
    await call('admin','post',path+'/'+review.id+'/decision',approve).expect(403);
    process.env[shared]='1';
    await call('admin','post',path+'/'+review.id+'/decision',approve).expect(200);
    await call('desk','post','/clients',{...applicant,phoneApprovalId:review.id}).expect(409);
    await call('receptionist','post','/clients',{...applicant,name:'Wrong applicant',phoneApprovalId:review.id}).expect(409);
    const approvals=await Promise.allSettled([0,1].map(()=>call('receptionist','post','/clients',{...applicant,phoneApprovalId:review.id})));
    const responses=approvals.map(item=>item.status==='fulfilled'?item.value:null);
    expect(responses.map(item=>item?.status).sort()).toEqual([201,409]);
    const created=responses.find(item=>item?.status===201)?.body.data;
    expect(created).toMatchObject({duplicatePhone:true});
    const {rows}=await pool.query(`SELECT c.linked_customer,(SELECT count(*)::int FROM priyopet_workspace.consent_events e
      WHERE e.client_id=c.id) AS consents FROM priyopet_workspace.clients c WHERE c.id=$1`,[created.id]);
    expect(rows).toEqual([{linked_customer:null,consents:0}]);
    const move=await data('receptionist','post','/clients',{name:'Existing family member '+run,phone:otherNumber});
    const pending=await data('receptionist','post',path,{...opts,name:'Existing family member '+run,targetId:move.id});
    await call('admin','post',path+'/'+pending.id+'/decision',approve).expect(200);
    await call('receptionist','patch','/clients/'+move.id,{revision:0,address:'Client revision changed'}).expect(200);
    await call('receptionist','patch','/clients/'+move.id,{revision:1,phone,phoneApprovalId:pending.id}).expect(409);
    await call('admin','post',path+'/'+pending.id+'/decision',{decision:'revoked',evidenceChecked:true}).expect(200);
  }finally{
    if(oldCanonical===undefined)delete process.env[canonical];else process.env[canonical]=oldCanonical;
    if(oldShared===undefined)delete process.env[shared];else process.env[shared]=oldShared;
    await pool.query("DELETE FROM priyopet_workspace.workspace_settings WHERE key='workspace'");
    if(prior)await pool.query(`INSERT INTO priyopet_workspace.workspace_settings(key,value,revision,updated_by,updated_at)
      VALUES($1,$2,$3,$4,$5)`, [prior.key,prior.value,prior.revision,prior.updated_by,prior.updated_at]);
  }
});

it('serializes two receptionists, protects rescheduling and restricts clinical history to the assigned doctor',async()=>{
  const schedule=await data('manager','post','/schedules',{doctorId,...interval('08:00','11:00')});
  const input={scheduleId:schedule.id,petId,...interval('08:00','08:30'),reason:'Synthetic consultation'};
  const results=await Promise.all([call('desk','post','/appointments',input),call('receptionist','post','/appointments',input)]);
  expect(results.map(row=>row.status).sort()).toEqual([201,409]);
  const id=results.find(row=>row.status===201)!.body.data.id;
  const path='/appointments/'+id;
  const move={scheduleId:schedule.id,...interval('09:00','09:30'),revision:0};
  await call('receptionist','patch',path+'/reschedule',move).expect(200);
  await call('desk','patch',path+'/reschedule',move).expect(409);
  await call('doctor','post',path+'/visit',{}).expect(409);
  await call('receptionist','patch',path+'/status',{status:'checked_in',revision:1}).expect(200);
  visitId=(await data('doctor','post',path+'/visit',{})).id;
  const visit='/visits/'+visitId;
  expect((await data('doctor','get',visit)).visit.intake_warning).toBe('Guardian-reported synthetic concern');
  await call('reviewer','get',visit).expect(404);
  await call('receptionist','get',visit).expect(403);
  const alert='/pets/'+petId+'/alerts';
  await call('receptionist','post',alert,{category:'allergy',severity:'critical',body:'Synthetic'}).expect(403);
  await data('doctor','post',alert,{category:'allergy',severity:'critical',body:'Synthetic clinical alert'});
  expect((await data('receptionist','get',alert))[0]).toMatchObject({severity:'critical',body:null});
  const lab=await call('doctor','post',visit+'/files').field('kind','laboratory')
    .attach('file',Buffer.from('%PDF-1.4\n%%EOF'),{filename:'fixture.pdf',contentType:'application/pdf'}).expect(201);
  await call('receptionist','post','/files/'+lab.body.data.id+'/grant',{}).expect(400);
  for(const category of ['vaccination','deworming','checkup']){
    const regimen=await data('manager','post','/preventive/regimens',{category,name:'Test '+category+' '+run,interval:7,unit:'day'});
    const event=await data('doctor','post',visit+'/preventive',{category,label:'Synthetic event',regimenId:regimen.id,administeredOn:day()});
    expect(event.due_on).toBe(day(7));
  }
  await data('doctor','post',visit+'/preventive',{category:'follow_up',label:'Review',dueOn:day(2)});
  await call('doctor','patch',visit,{symptoms:'Fixture',diagnosis:'Synthetic diagnosis',notes:'No clinical advice',revision:0,finalize:true}).expect(200);
  await call('doctor','patch',visit,{symptoms:'',diagnosis:'',notes:'changed',revision:1,finalize:true}).expect(409);
  expect((await data('doctor','get',visit)).preventiveHistory).toHaveLength(4);
});

it('reviews a synthetic calculation independently and preserves both issued versions with minimal QR status',async()=>{
  for(const id of [doctorId,reviewerId])await data('admin','patch','/doctors/'+id+'/profile',{registration:'TEST-'+id});
  medicineId=(await data('manager','post','/medicines',{name:'পরীক্ষা '+run,sku:'R8-'+run,unit:'fixture',price:'20',lowUnits:9})).id;
  const rule=await data('doctor','post','/prescribing/rules',{medicineId,species:'Synthetic species',protocol:'Arithmetic fixture only',
    rate:'2',minWeight:'1',maxWeight:'9',maxAmount:'20'});
  const decision={approved:true,evidence:'Independent synthetic arithmetic check'};
  await call('doctor','post','/prescribing/rules/'+rule.id+'/decision',decision).expect(403);
  await call('reviewer','post','/prescribing/rules/'+rule.id+'/decision',decision).expect(200);
  // The first consultation is finalized. Use a new encounter for new measurements.
  const schedule=await data('manager','post','/schedules',{doctorId,...interval('12:00','14:00')});
  const booked=await data('desk','post','/appointments',{scheduleId:schedule.id,petId,reason:'Synthetic review',...interval('12:00','12:30')});
  await call('desk','patch','/appointments/'+booked.id+'/status',{status:'checked_in',revision:0}).expect(200);
  visitId=(await data('doctor','post','/appointments/'+booked.id+'/visit',{})).id;
  const visit='/visits/'+visitId;
  const measurement=await data('doctor','post',visit+'/measurements',{weight:'3.50'});
  const calculation=await data('doctor','post',visit+'/dose-review',{ruleId:rule.id,measurementId:measurement.id,confirmed:true},200);
  expect(calculation.amount).toBe('7');
  const line={medicineId,medicine:'Arithmetic fixture',dose:'No treatment',strength:'Test',duration:'Test',frequency:'Test'};
  const template=await data('doctor','post','/prescription-templates',{name:'Synthetic template',items:[line]});
  const first=await data('doctor','post',visit+'/prescriptions',{templateId:template.id});
  await call('doctor','post','/prescriptions/'+first.id+'/issue',{confirmed:true}).expect(200);
  const next=await data('doctor','post',visit+'/prescriptions',{items:[{...line,doseReviewId:calculation.id}]});
  rxId=next.id;
  const signaturePath='/doctor-signature';
  const signaturePng=(await sharp({create:{width:4,height:2,channels:3,background:'#223344'}}).png().toBuffer()).toString('base64');
  const signatureInput={previousId:null,confirmed:true,png:signaturePng};
  await call('admin','get',signaturePath).expect(403);
  await call('doctor','patch',signaturePath,signatureInput).expect(403);
  const previousPolicy=process.env.PRIYOPET_SQL_DOCTOR_SIGNATURE_POLICY_APPROVED;
  process.env.PRIYOPET_SQL_DOCTOR_SIGNATURE_POLICY_APPROVED='1';
  try {
    const saved=await data('doctor','patch',signaturePath,signatureInput);
    expect(saved.signature).toEqual({id:expect.any(String),createdAt:expect.any(String)});
    await call('doctor','patch',signaturePath,signatureInput).expect(409);
    const other=await data('reviewer','patch',signaturePath,signatureInput);
    await call('doctor','post','/prescriptions/'+rxId+'/issue',{confirmed:true,signatureId:other.signature.id}).expect(409);
    await call('doctor','post','/prescriptions/'+rxId+'/issue',{confirmed:true,signatureId:saved.signature.id}).expect(200);
    const signed=await call('doctor','get','/prescriptions/'+rxId+'/pdf').expect(200);
    const evidence=await connection.pool.query(`SELECT signature_id FROM priyopet_workspace.prescription_signature_evidence
      WHERE prescription_id=$1`,[rxId]);
    expect(evidence.rows).toEqual([{signature_id:saved.signature.id}]);
    await call('doctor','delete',signaturePath,{previousId:saved.signature.id}).expect(200);
    await call('doctor','get','/prescriptions/'+rxId+'/pdf').expect(200)
      .expect(({body})=>expect(Buffer.compare(signed.body,body)).toBe(0));
  } finally {
    if(previousPolicy===undefined)delete process.env.PRIYOPET_SQL_DOCTOR_SIGNATURE_POLICY_APPROVED;
    else process.env.PRIYOPET_SQL_DOCTOR_SIGNATURE_POLICY_APPROVED=previousPolicy;
  }
  const versions=await data('doctor','get',visit+'/prescriptions');
  expect(versions.map((v:{version:number})=>v.version)).toEqual([2,1]);
  expect((await data('doctor','get','/prescriptions/'+rxId)).items[0].dose).toBe('7 mg');
  const refs=await connection.pool.query('SELECT reference,prescription_id FROM priyopet_workspace.document_verifications WHERE prescription_id=ANY($1::uuid[])',[[first.id,rxId]]);
  expect(refs.rows).toHaveLength(2);
  for(const row of refs.rows){
    const res=await request(app).get('/api/document-verification/'+row.reference).expect(200);
    expect(res.body.data).toEqual({status:row.prescription_id===rxId?'valid':'no_longer_current'});
  }
  const pdf=await call('doctor','get','/prescriptions/'+rxId+'/pdf').expect(200);
  expect(pdf.body.toString('latin1')).toContain('NotoSansBengali');
  const {rows:[artifact]}=await connection.pool.query('SELECT payload,sha256 FROM priyopet_workspace.prescription_artifacts WHERE prescription_id=$1',[rxId]);
  expect(Buffer.compare(pdf.body,artifact.payload)).toBe(0);
  expect(artifact.sha256).toBe(createHash('sha256').update(pdf.body).digest('hex'));
  await call('doctor','post','/prescriptions/'+rxId+'/issue',{confirmed:true}).expect(200);
  const reprint=await call('doctor','get','/prescriptions/'+rxId+'/pdf').expect(200);
  expect(Buffer.compare(pdf.body,reprint.body)).toBe(0);
  await expect(connection.pool.query('DELETE FROM priyopet_workspace.prescription_artifacts WHERE prescription_id=$1',[rxId])).rejects.toMatchObject({code:'55000'});
  await call('desk','get','/prescriptions/'+rxId+'/pdf').expect(403);
  await call('doctor','patch',visit,{symptoms:'Synthetic',diagnosis:'Fixture',notes:'No treatment',revision:0,finalize:true}).expect(200);
  expect(await data('doctor','get',visit+'/history')).toHaveLength(2);
});

it('posts a single mixed invoice with FEFO and an independently reconciled service commission',async()=>{
  const supplier=await data('manager','post','/suppliers',{name:'Test supplier '+run});
  const line={medicineId,packages:1,purchaseUnit:'box',unitBaseCost:'7'};
  const purchase={supplierId:supplier.id,reference:'P-'+run,purchasedOn:day(-12),lines:[
    {...line,lot:'Later',expiresOn:day(90),unitsPerPurchase:10},
    {...line,lot:'Early',expiresOn:day(15),unitsPerPurchase:4},
    {...line,lot:'Expired',expiresOn:day(-1),unitsPerPurchase:12},
  ]};
  const receipt=await data('manager','post','/purchases',purchase);
  expect((await data('manager','post','/purchases',purchase)).id).toBe(receipt.id);
  const details=await data('manager','get','/purchases/'+receipt.id);
  expect(details.lots).toHaveLength(3);
  const lot=(name:string)=>details.lots.find((row:{lot_number:string})=>row.lot_number===name);
  earlyLot=lot('Early').id;
  lateLot=lot('Later').id;
  expect(lot('Early')).toMatchObject({state:'quarantine',received:4,original_cost_minor:'2800'});
  await call('manager','post','/lots/'+lot('Expired').id+'/release',{inspected:true}).expect(409);
  for(const id of [earlyLot,lateLot])await call('manager','post','/lots/'+id+'/release',{inspected:true}).expect(200);
  const serviceCode='SRV-'+run;
  const service=await data('manager','post','/services',{code:serviceCode,label:'Synthetic service',price:'100'});
  await data('manager','post','/commission-rates',{doctorId,serviceCode,basisPoints:1000,effectiveOn:day()});
  const item={kind:'prescribed',prescriptionId:rxId,position:1,quantity:6};
  const input={key:randomUUID(),clientId,visitId,lines:[{kind:'service',serviceId:service.id,quantity:1},item]};
  invoiceId=(await data('receptionist','post','/invoices',input)).id;
  expect((await data('receptionist','post','/invoices',input)).id).toBe(invoiceId);
  const path='/invoices/'+invoiceId;
  const draft=await data('receptionist','get',path);
  expect(draft.invoice.total_minor).toBe('22000');
  await call('desk','get',path).expect(404);
  await call('receptionist','get',path+'/pdf').expect(404);
  const discount={lineId:draft.lines[0].id,discount:'10',reason:'Test discount',revision:0};
  await call('receptionist','patch',path+'/discount',discount).expect(403);
  await call('manager','patch',path+'/discount',discount).expect(200);
  await call('manager','patch',path+'/discount',discount).expect(409);
  const issue={confirmed:true,revision:1};
  await call('receptionist','post',path+'/issue',{...issue,revision:0}).expect(409);
  const issued=await Promise.all([data('receptionist','post',path+'/issue',issue,200),data('receptionist','post',path+'/issue',issue,200)]);
  expect(issued[0].number).toBe(issued[1].number);
  await call('receptionist','post','/invoices',{...input,key:randomUUID()}).expect(404);
  const lots=await data('manager','get','/purchases/'+receipt.id);
  expect(lots.lots.map((x:{lot_number:string;on_hand:number})=>[x.lot_number,x.on_hand]).sort()).toEqual([['Early',0],['Expired',12],['Later',8]]);
  const report=await data('manager','get','/reports/commissions?from='+day()+'&to='+day()+'&serviceCode='+serviceCode);
  expect(report).toMatchObject([{basis:'9000',commission:'900',visits:'1'}]);
  const rateReport='/reports/commissions?from='+day()+'&to='+day()+'&serviceCode='+serviceCode+'&breakdown=rate';
  expect(await data('manager','get',rateReport)).toMatchObject([{service:serviceCode.toUpperCase(),rate_bps:1000,basis:'9000',commission:'900',visits:'1'}]);
  const invoiceReport=rateReport.replace('breakdown=rate','breakdown=invoice');
  expect(await data('manager','get',invoiceReport)).toMatchObject([{invoice_number:issued[0].number,issued_on:day(),basis:'9000',commission:'900'}]);
  await call('manager','get',invoiceReport+'&format=csv').expect(200).expect('Content-Type',/text\/csv/);
  await call('receptionist','get',invoiceReport).expect(403);
  await call('manager','get',rateReport+'&format=csv').expect(200).expect('Content-Type',/text\/csv/);
  const inventory=await data('manager','get','/reports/inventory?from='+day()+'&to='+day());
  expect(inventory.find((x:{id:string})=>x.id===medicineId)).toMatchObject({available:'8',expired:'12',purchase_priority:'reorder'});
  const catalogue=await data('receptionist','get','/medicines?search=R8-'+run);
  expect(catalogue[0]).not.toHaveProperty('cost_minor');
  for(const format of ['a4','thermal']){
    const pdf=await call('receptionist','get',path+'/pdf?format='+format).expect(200);
    expect(pdf.body.toString('latin1')).toContain('NotoSansBengali');
  }
  await call('desk','get',path+'/pdf').expect(404);
  await call('receptionist','get','/reports/commissions?from='+day()+'&to='+day()).expect(403);
});

it('posts independently reviewed commission corrections and payouts without rewriting the original calculation',async()=>{
  const {pool}=connection;
  const entries='/commission-settlements/entries',requests='/commission-settlements/requests',settings='/settings/commission-settlement';
  const prior=(await pool.query("SELECT * FROM priyopet_workspace.workspace_settings WHERE key='commission_settlement_policy'")).rows[0];
  const env='PRIYOPET_SQL_COMMISSION_SETTLEMENT_APPROVED',old=process.env[env];
  delete process.env[env];
  const {rows:[entry]}=await pool.query<{id:string}>(`SELECT e.id FROM priyopet_workspace.commission_entries e
    JOIN priyopet_workspace.invoice_lines l ON l.id=e.line_id WHERE l.invoice_id=$1`,[invoiceId]);
  const make=(kind:string,amount:string,evidenceReference:string)=>({
    entryId:entry.id,requestKey:randomUUID(),kind,amount,evidenceReference,rationale:'Synthetic commission review',
  });
  const post={decision:'posted',evidenceChecked:true};
  try {
    await call('receptionist','get',entries).expect(403);
    await call('doctor','get',requests).expect(403);
    const policy=await data('admin','get',settings);
    const patch={revision:policy.revision,value:{allowCorrections:true,allowPayouts:true}};
    await call('admin','patch',settings,patch).expect(403);
    await call('superadmin','patch',settings,patch).expect(403);
    const correction=make('correction','-1.00','REV-'+run);
    await call('manager','post',requests,correction).expect(403);
    process.env[env]='1';
    await data('superadmin','patch',settings,patch);
    await call('superadmin','patch',settings,patch).expect(409);
    const proposal=await data('manager','post',requests,correction);
    expect(await data('manager','post',requests,correction)).toEqual(proposal);
    await call('manager','post',requests,{...correction,amount:'-2'}).expect(409);
    await call('admin','post',requests+'/'+proposal.id+'/decision',post).expect(403);
    await call('superadmin','post',requests+'/'+proposal.id+'/decision',post).expect(200);
    await call('superadmin','post',requests+'/'+proposal.id+'/decision',post).expect(200);
    const self=await data('superadmin','post',requests,make('correction','1.00','SELF-'+run));
    await call('superadmin','post',requests+'/'+self.id+'/decision',post).expect(403);
    const one=await data('manager','post',requests,make('payout','7.00','VOUCHER-'+run+'-one'));
    const two=await data('manager','post',requests,make('payout','7.00','VOUCHER-'+run+'-two'));
    const race=await Promise.all([one,two].map(row=>call('superadmin','post',requests+'/'+row.id+'/decision',post)));
    expect(race.map(result=>result.status).sort()).toEqual([200,409]);
    const winning=race[0].status===200?'one':'two';
    const repeated=await data('manager','post',requests,make('payout','1.00',('VOUCHER-'+run+'-'+winning).toLowerCase()));
    await call('superadmin','post',requests+'/'+repeated.id+'/decision',post).expect(409);
    const overcorrect=await data('manager','post',requests,make('correction','-2.00','TOO-MUCH-'+run));
    await call('superadmin','post',requests+'/'+overcorrect.id+'/decision',post).expect(409);
    const updated=await data('manager','get',entries+'?entryId='+entry.id);
    expect(updated.items).toMatchObject([{amount_minor:'900',correction_minor:'-100',paid_minor:'700',payable_minor:'100'}]);
    const report=await data('manager','get','/reports/commissions?from='+day()+'&to='+day()+'&serviceCode=SRV-'+run);
    expect(report).toMatchObject([{commission:'900',adjustment:'-100',paid:'700',payable:'100'}]);
    await expect(pool.query('UPDATE priyopet_workspace.commission_entries SET amount_minor=0 WHERE id=$1',[entry.id]))
      .rejects.toMatchObject({code:'55000'});
  }finally{
    if(old===undefined)delete process.env[env];else process.env[env]=old;
    await pool.query("DELETE FROM priyopet_workspace.workspace_settings WHERE key='commission_settlement_policy'");
    if(prior)await pool.query(`INSERT INTO priyopet_workspace.workspace_settings(key,value,revision,updated_by,updated_at)
      VALUES($1,$2,$3,$4,$5)`,[prior.key,prior.value,prior.revision,prior.updated_by,prior.updated_at]);
  }
});

it('records partial payment once, scopes positive balances, settles and closes the actual drawer',async()=>{
  const drawer=await data('receptionist','post','/cash',{opening:'50'});
  const path='/invoices/'+invoiceId+'/receipts';
  const payment={key:randomUUID(),tender:'cash',amount:'80'};
  receiptId=(await data('receptionist','post',path,payment)).id;
  expect((await data('receptionist','post',path,payment)).id).toBe(receiptId);
  await call('receptionist','post',path,{...payment,amount:'81'}).expect(409);
  await call('receptionist','post',path,{...payment,key:randomUUID(),amount:'131'}).expect(409);
  for(const role of ['manager','receptionist'] as const){
    const rows=await data(role,'get','/billing/outstanding');
    expect(rows.find((row:{id:string})=>row.id===clientId)).toMatchObject({invoice_count:1,outstanding_minor:'13000'});
  }
  expect(await data('desk','get','/billing/outstanding')).not.toContainEqual(expect.objectContaining({id:clientId}));
  await call('doctor','get','/billing/outstanding').expect(403);
  await data('receptionist','post',path,{...payment,key:randomUUID(),amount:'130'});
  expect(await data('receptionist','get',path)).toHaveLength(2);
  expect(await data('manager','get','/billing/outstanding')).not.toContainEqual(expect.objectContaining({id:clientId}));
  const closing=await data('receptionist','post','/cash/'+drawer.id+'/close',{counted:'260',note:'Synthetic close'},200);
  expect(closing).toMatchObject({expected:'26000',counted:'26000',variance:'0'});
  await call('receptionist','post','/cash/'+drawer.id+'/close',{counted:'260',note:'Repeated'}).expect(409);
});

it('bounds a returned lot and separates a settled refund from the original sale and payment',async()=>{
  const eligible=await data('receptionist','get','/invoices/'+invoiceId+'/returnable');
  const line=eligible.find((row:{lot_id:string})=>row.lot_id===earlyLot);
  expect(line.eligible_units).toBe(4);
  const intake={key:randomUUID(),lotId:earlyLot,lineId:line.line_id,quantity:1,reason:'Synthetic return'};
  const returned=await data('receptionist','post','/product-returns',intake);
  await call('receptionist','post','/product-returns',{...intake,key:randomUUID(),quantity:4}).expect(400);
  await call('manager','post','/product-returns/'+returned.id+'/decision',{decision:'quarantine',reason:'Test review'}).expect(200);
  const refund=await data('manager','post','/refunds',{receiptId,amount:'10',reason:'Test refund'});
  const path='/refunds/'+refund.id;
  await call('manager','post',path+'/authorize',{detail:'Self approval'}).expect(403);
  await call('admin','post',path+'/authorize',{detail:'Independent approval'}).expect(200);
  const drawer=await data('admin','post','/cash',{opening:'20'});
  const settlement={approved:true,detail:'Synthetic settlement',proof:'TEST-'+run};
  await call('admin','post',path+'/decision',settlement).expect(200);
  await call('admin','post',path+'/decision',settlement).expect(409);
  await call('manager','post','/product-returns/'+returned.id+'/refund-allocation',{settlementId:refund.id,amount:'10',reason:'Fixture allocation'}).expect(201);
  const close=await data('admin','post','/cash/'+drawer.id+'/close',{counted:'10',note:'Test close'},200);
  expect(close.expected).toBe('1000');
  const reports=await data('manager','get','/reports/products?from='+day()+'&to='+day()+'&channel=pharmacy');
  expect(reports.find((row:{sku_key:string})=>row.sku_key===medicineId)).toMatchObject({
    units:'6',gross_minor:'12000',cogs_minor:'4200',gross_margin_minor:'7800',return_intake:'1',
    settled_refunds_minor:'1000',after_allocations_minor:'11000',
  });
  const daily=await data('manager','get','/reports/daily-finance?from='+day()+'&to='+day());
  const actual=await connection.pool.query(`SELECT coalesce(sum(i.total_minor),0)::text AS issued
    FROM priyopet_workspace.invoices i WHERE i.status='issued' AND (i.issued_at AT TIME ZONE 'Asia/Dhaka')::date=$1`,[day()]);
  expect(daily[0].issued_minor).toEqual(actual.rows[0].issued);
  expect((await data('manager','get','/invoices/'+invoiceId)).invoice.total_minor).toBe('21000');
});

it('publishes clinic times without patient data and lets reception confirm one private request per time',async()=>{
  const date=day(3), stamp=(hour:string)=>date+'T'+hour+':00.000Z';
  const path='/settings/public-clinic',web='/api/public/clinic',mine='/api/customer/appointments';
  const doctor=(await data('admin','get',path)).doctors.find((d:{id:string})=>d.id===doctorId);
  const service=await data('admin','post','/services',{code:'WEB-'+run,label:'Web fixture',price:'100'});
  const publication={published:true,bio:'Available by request',revision:doctor.revision,services:[{service:service.id,minutes:30}]};
  await call('doctor','patch',path+'/'+doctorId,publication).expect(403);
  await call('admin','patch',path+'/'+doctorId,publication).expect(200);
  await call('admin','patch',path+'/'+doctorId,publication).expect(409);
  const directory=(await request(app).get(web).expect(200)).body.data;
  const profile=directory.find((p:{id:string})=>p.id===doctorId);
  expect(profile.bio).toBe(publication.bio);
  expect(JSON.stringify(profile)).not.toMatch(/registration|email|phone|signature|linked_customer/);
  const schedule=await data('manager','post','/schedules',{doctorId,startsAt:stamp('03:00'),endsAt:stamp('04:00')});
  const blocks='/schedules/'+schedule.id+'/blocks';
  await call('manager','patch',blocks,{start:stamp('03:30'),end:stamp('04:00'),block:true}).expect(200);
  const query={date,doctor:doctorId,service:service.id};
  const times=async()=>(await request(app).get(web+'/slots').query(query).expect(200)).body.data;
  expect(await times()).toEqual([stamp('03:00')]);
  const week=await request(app).get(web+'/slots').query({...query,date:day(1),days:7}).expect(200);
  expect(week.body.data).toEqual([stamp('03:00')]);
  await request(app).get(web+'/slots').query({...query,days:999}).expect(400);
  const body={...query,start:stamp('03:00'),pet:petId,minutes:30,fee:'10000',requestId:randomUUID()};
  await request(app).get(mine).expect(401);
  await call('customer','post',mine,body).expect(404);
  await connection.pool.query(`UPDATE priyopet_workspace.clients SET linked_customer=(
    SELECT id FROM priyopet_identity.accounts WHERE realm='customer' AND email=$1) WHERE id=$2`,
    ['customer.'+run+'@example.test',clientId]);
  await call('customer','post',mine,{...body,start:stamp('03:30')}).expect(409);
  await call('customer','post',mine,{...body,fee:'1'}).expect(409);
  const inputs=[body,{...body,requestId:randomUUID()}];
  const race=await Promise.all(inputs.map(input=>call('customer','post',mine,input)));
  expect(race.map(result=>result.status).sort()).toEqual([201,409]);
  const index=race.findIndex(result=>result.status===201);
  const {id}=race[index].body.data;
  expect(await data('customer','post',mine,inputs[index])).toEqual({id,status:'requested'});
  expect(await times()).toEqual([]);
  await call('manager','patch',blocks,{start:stamp('03:00'),end:stamp('03:30'),block:true}).expect(409);
  expect(await data('desk','get','/appointments?date='+date)).toContainEqual(expect.objectContaining({id,status:'requested'}));
  const change='/appointments/'+id+'/status';
  await call('desk','patch',change,{status:'checked_in',revision:0}).expect(409);
  await call('desk','patch',change,{status:'scheduled',revision:0}).expect(200);
  const overview=await data('customer','get',mine);
  expect(overview.bookings).toContainEqual(expect.objectContaining({id,status:'scheduled',fee:'10000'}));
  expect(JSON.stringify(overview)).not.toMatch(/diagnosis|notes|intake_warning|client_id|reason/);
  await call('desk','patch',change,{status:'cancelled',revision:1}).expect(200);
  expect(await times()).toEqual([stamp('03:00')]);
});

it('reconciles historical missing allocations and a linked sale without inventing costs or double deductions',async()=>{
  const product=await data('admin','post',shop+'/products',{name:'Linked fixture '+run,priceRegular:25,priceDiscounted:20,stock:9});
  const purchase=async()=>{
    await call('customer','post','/api/customer/cart/items',{productId:product._id,quantity:1}).expect(200);
    const order=await data('customer','post',orders,submission());
    const path=shop+'/orders/'+order._id;
    await call('admin','patch',path+'/verify-payment',{}).expect(200);
    for(const orderStatus of ['Processing','Shipped','Delivered'])await call('admin','patch',path+'/status',{orderStatus}).expect(200);
    return order;
  };
  const earlier=await purchase();
  const link=await data('manager','post','/inventory/link-review',{productId:product._id,medicineId,quantity:8,evidence:'Test count',unitsMatch:true});
  const decision={decision:'linked',reviewed:true};
  await call('manager','post','/inventory/link-review/'+link.id+'/decision',decision).expect(409);
  await call('admin','post','/inventory/link-review/'+link.id+'/decision',decision).expect(200);
  const online='/medicines/'+medicineId+'/online';
  const detail='/api/public/shop/products/'+product.slug;
  const setPolicy=async(policy:string,expected=200)=>{
    const {rows:[{revision}]}=await connection.pool.query('SELECT revision FROM priyopet_workspace.medicines WHERE id=$1',[medicineId]);
    await call('admin','patch',online,{revision,policy}).expect(expected);
  };
  const cartItem={productId:product._id,quantity:1};
  await request(app).get(detail).expect(404);
  await call('customer','post','/api/customer/cart/items',cartItem).expect(404);
  await call('manager','patch',online,{policy:'approved',revision:0}).expect(403);
  await setPolicy('approved');
  const published=(await request(app).get(detail).expect(200)).body.data.product;
  expect(published).toMatchObject({availabilityOnly:true,stock:1,priceDiscounted:20});
  expect(JSON.stringify(published)).not.toMatch(/inventoryRevision|catalogRevision|supplier|cost_minor|lot_number|imagePublicIds/);
  await call('customer','post','/api/customer/cart/items',cartItem).expect(200);
  await setPolicy('prescription');
  await setPolicy('approved',409);
  await request(app).get(detail).expect(404);
  await call('customer','post',orders,submission()).expect(409);
  await call('customer','delete','/api/customer/cart/items',{productId:product._id}).expect(200);
  await setPolicy('hidden');
  await setPolicy('approved');
  const current=await purchase();
  const evidence=await data('manager','get','/inventory/lot-evidence');
  const first=evidence.find((x:{order_number:string})=>x.order_number===earlier.orderNumber);
  const second=evidence.find((x:{order_number:string})=>x.order_number===current.orderNumber);
  expect(first).toMatchObject({allocated:'0',evidence:'missing',lots:[]});
  expect(second).toMatchObject({allocated:'1',evidence:'matched',lots:[{id:lateLot,units:1,cost_minor:'700'}]});
  const missing=await data('manager','get','/inventory/lot-evidence?missing=true');
  expect(missing).toContainEqual(first);
  expect(missing).not.toContainEqual(second);
  const productReport=await data('manager','get','/reports/products?from='+day()+'&to='+day()+'&channel=web-verified&search='+run);
  expect(productReport).toContainEqual(expect.objectContaining({units:'2',cogs_minor:null,gross_margin_minor:null}));
  const path=orders+'/'+current._id+'/returns';
  const lines=await data('customer','get',path);
  const requested=await data('customer','post',path,{key:randomUUID(),lineId:lines.lines[0].id,units:1,reason:'Synthetic return'});
  const review=shop+'/orders/'+current._id+'/returns/'+requested.id;
  await call('admin','post',review,{action:'intake',outcome:'received',note:'Synthetic'}).expect(200);
  await call('superadmin','post',review,{action:'disposition',outcome:'quarantine',note:'Synthetic'}).expect(200);
  await call('superadmin','post',review,{action:'authorize',outcome:'credit_adjustment',amount:'5',note:'Synthetic credit'}).expect(200);
  await call('admin','post',review,{action:'post',proof:'TEST-'+run}).expect(200);
  await call('customer','get',orders+'/'+current._id+'/invoice.pdf').expect(200);
  const shopExport='/api/customer/account-export';
  const account=await data('customer','get',shopExport);
  expect(account.orders).toContainEqual(expect.objectContaining({reference:current._id,payment_status:'Verified'}));
  expect(JSON.stringify(account)).not.toMatch(/password|refresh_token|payment_reference|shipping_phone/i);
  await call('admin','get',shopExport).expect(401);
  await call('customer','get',shopExport+'?after=invalid').expect(400);
  expect((await data('customer','get',shopExport+'?after='+current._id)).orders.every((row:{reference:string})=>row.reference>current._id)).toBe(true);
  const products=await data('manager','get','/reports/products?from='+day()+'&to='+day()+'&channel=web-verified&search='+run);
  expect(products).toContainEqual(expect.objectContaining({credit_minor:'500',return_intake:'1',after_allocations_minor:'3500'}));
  const grouped=await data('manager','get','/reports/products?from='+day()+'&to='+day()+'&channel=web-verified&breakdown=product&search='+product._id);
  expect(grouped).toEqual([expect.objectContaining({sku:product._id,units:'2',credit_minor:'500',return_intake:'1',after_allocations_minor:'3500',cogs_minor:null})]);
  expect((await data('admin','get',shop+'/products/'+product._id)).stock).toBe(7);
});

it('groups two verified variants by product without losing their distinct SKU totals or inventing refunds',async()=>{
  const product=await data('admin','post',shop+'/products',{name:'Report rollup '+run,hasVariants:true,variants:[
    {label:'Small',priceRegular:25,priceDiscounted:20,stock:3},
    {label:'Large',priceRegular:35,priceDiscounted:30,stock:3},
  ]});
  for(const variant of product.variants)
    await call('customer','post','/api/customer/cart/items',{productId:product._id,variantId:variant._id,quantity:1}).expect(200);
  const order=await data('customer','post',orders,submission());
  const orderPath=shop+'/orders/'+order._id;
  await call('admin','patch',orderPath+'/verify-payment',{}).expect(200);
  await call('admin','patch',orderPath+'/status',{orderStatus:'Cancelled'}).expect(200);
  const path='/reports/products?from='+day()+'&to='+day()+'&channel=web-verified';
  const skus=await data('manager','get',path+'&search=Report%20rollup%20'+run);
  expect(skus.map((row:{sales_minor:string})=>row.sales_minor).sort()).toEqual(['2000','3000']);
  const productPath=path+'&breakdown=product&search='+product._id;
  expect(await data('manager','get',productPath)).toEqual([expect.objectContaining({sku:product._id,units:'2',
    gross_minor:'6000',discount_minor:'1000',sales_minor:'5000',settled_refunds_minor:null,after_allocations_minor:'5000'})]);
  await call('manager','get',productPath+'&format=csv').expect(200).expect('Content-Type',/text\/csv/);
  await call('manager','get',productPath+'&format=pdf').expect(200).expect('Content-Type',/application\/pdf/);
  await call('receptionist','get',productPath).expect(403);
});

it('preserves variant photo assignments through the HTTP validators on creation and update',async()=>{
  const cover='https://example.test/fixture-cover.png';
  const alt='https://example.test/fixture-variant.png';
  const created=await data('admin','post',shop+'/products',{name:'HTTP variant photo '+run,
    hasVariants:true,images:[cover,alt],variants:[{label:'Photo SKU',priceRegular:'20.00',priceDiscounted:'19.00',stock:'4',imageUrl:alt}]});
  expect(created.variants[0]).toMatchObject({imageUrl:alt,stock:4});
  const updated=await data('admin','patch',shop+'/products/'+created._id,{
    catalogRevision:created.catalogRevision,inventoryRevision:created.inventoryRevision,
    variants:[{_id:created.variants[0]._id,label:'Renamed photo SKU',priceRegular:20,priceDiscounted:19,imageUrl:cover}],
  });
  expect(updated.variants[0]).toMatchObject({_id:created.variants[0]._id,imageUrl:cover,stock:4});
  await request(app).get('/api/public/shop/products/'+created.slug).expect(200)
    .expect(({body})=>expect(body.data.product.variants[0].imageUrl).toBe(cover));
  await call('admin','delete',shop+'/products/'+created._id).expect(200);
});

it('uses approved bilingual appointment settings, safely invalidates a queued rule and rejects stale edits',async()=>{
  const path='/settings/appointment-messages';
  const code='appointment-'+run;
  const {pool}=connection;
  const initial=(await pool.query("SELECT * FROM priyopet_workspace.workspace_settings WHERE key='appointment_message_policy'")).rows[0];
  const snapshot=await data('admin','get',path);
  const old=process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED;
  const value={booked:{channel:'email',template:code},moved:null,'day-before':{channel:'email',template:code,time:'10:15'},completed:null};
  try {
    await call('admin','patch',path,{revision:snapshot.revision,value}).expect(403);
    await data('superadmin','post','/comms/templates',{code,channel:'email',locale:'bn-BD',body:'Synthetic message',approve:true});
    await call('superadmin','patch',path,{revision:snapshot.revision,value}).expect(400);
    await data('superadmin','post','/comms/templates',{code,channel:'email',locale:'en-BD',body:'Synthetic message',approve:true});
    const saved=await data('superadmin','patch',path,{revision:snapshot.revision,value});
    await call('superadmin','patch',path,{revision:snapshot.revision,value}).expect(409);
    const startsAt=day(3)+'T12:00:00+06:00',endsAt=day(3)+'T12:30:00+06:00';
    const schedule=await data('manager','post','/schedules',{doctorId,startsAt,endsAt});
    const input={scheduleId:schedule.id,petId,startsAt,endsAt,reason:'Synthetic appointment configuration'};
    const booked=await data('receptionist','post','/appointments',input);
    const jobs=async()=>(await pool.query<{dedup_key:string;fallback_root:null;scheduled:string}>(`SELECT dedup_key,fallback_root,
      to_char(due_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD HH24:MI') AS scheduled FROM priyopet_workspace.message_jobs
      WHERE appointment_id=$1 ORDER BY due_at`,[booked.id])).rows;
    expect(await jobs()).toHaveLength(0);
    process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED='1';
    await Promise.all([repo.transact(tx=>queueAppointmentNotice(tx,booked.id,'booked')),
      repo.transact(tx=>queueAppointmentNotice(tx,booked.id,'booked'))]);
    const queued=await jobs();
    expect(queued).toHaveLength(2);
    expect(queued[1].scheduled).toBe(day(2)+' 10:15');
    expect(await repo.transact(tx=>appointmentNoticeAllowed(tx,queued[0]))).toBe(true);
    await data('superadmin','patch',path,{revision:saved.revision,value:{...value,booked:null}});
    expect(await repo.transact(tx=>appointmentNoticeAllowed(tx,queued[0]))).toBe(false);
    await repo.transact(tx=>queueAppointmentNotice(tx,booked.id,'booked'));
    expect(await jobs()).toHaveLength(2);
  } finally {
    if(old===undefined)delete process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED;
    else process.env.PRIYOPET_SQL_APPOINTMENT_MESSAGES_APPROVED=old;
    await pool.query("DELETE FROM priyopet_workspace.workspace_settings WHERE key='appointment_message_policy'");
    if(initial)await pool.query(`INSERT INTO priyopet_workspace.workspace_settings(key,value,revision,updated_by,updated_at)
      VALUES($1,$2,$3,$4,$5)`,[initial.key,initial.value,initial.revision,initial.updated_by,initial.updated_at]);
  }
});

it('hashes the attachment content and custody metadata within the captured database snapshot',async()=>{
  const client=await connection.pool.connect();
  try{
    await client.query('BEGIN');
    const original=await describePrivateFiles(client);
    expect(original.active).toBeGreaterThan(0);
    const {rows:[photo]}=await client.query<{id:string}>(`SELECT id FROM priyopet_workspace.private_files
      WHERE pet_id=$1 AND removed_at IS NULL LIMIT 1`,[petId]);
    await client.query("UPDATE priyopet_workspace.private_files SET caption='Fixture custody check' WHERE id=$1",[photo.id]);
    const changed=await describePrivateFiles(client);
    expect(changed).toMatchObject({files:original.files,active:original.active,bytes:original.bytes});
    expect(changed.digest).not.toBe(original.digest);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

it('queues preventive reminders once and blocks dispatch without opt-in',async()=>{
  const code='R8-'+run;
  const template={code,channel:'sms',locale:'bn-BD',body:'Synthetic reminder',approve:true};
  await data('manager','post','/comms/templates',template);
  const input={channel:'sms',template:code};
  expect((await data('manager','post','/comms/reminders',input)).queued).toBeGreaterThanOrEqual(6);
  expect((await data('manager','post','/comms/reminders',input)).queued).toBe(0);
  const jobs=await connection.pool.query(`SELECT r.category,r.due_on-(j.due_at AT TIME ZONE 'Asia/Dhaka')::date AS offset_days,
    to_char(j.due_at AT TIME ZONE 'Asia/Dhaka','HH24:MI') AS scheduled FROM priyopet_workspace.message_jobs j
    JOIN priyopet_workspace.preventive_records r ON r.id=j.preventive_id
    WHERE j.client_id=$1 AND j.template_code=$2 AND r.category<>'follow_up' ORDER BY r.category,offset_days`,[clientId,code]);
  expect(jobs.rows.map(row=>row.offset_days)).toEqual([1,7,1,7,1,7]);
  expect(jobs.rows.every(row=>row.scheduled==='09:00')).toBe(true);
  const send=vi.fn<Parameters<MessageTransport['send']>,ReturnType<MessageTransport['send']>>(
    async()=>({status:'sent',reference:'mock-'+run}));
  await connection.pool.query(`UPDATE priyopet_workspace.message_jobs SET due_at=(
    SELECT least(min(due_at),now())-interval '1 day' FROM priyopet_workspace.message_jobs WHERE status='queued')
    WHERE client_id=$1 AND template_code=$2`,[clientId,code]);
  await dispatchWorkspaceJob(repo,{send},{channels:['sms']});
  expect(send).not.toHaveBeenCalled();
  await data('receptionist','post','/clients/'+clientId+'/consent',{channel:'sms',purpose:'care_reminder',allowed:true});
  await dispatchWorkspaceJob(repo,{send},{channels:['sms']});
  expect(send).toHaveBeenCalledTimes(1);
  await data('receptionist','post','/clients/'+clientId+'/consent',{channel:'sms',purpose:'care_reminder',allowed:false});
  await dispatchWorkspaceJob(repo,{send},{channels:['sms']});
  expect(send).toHaveBeenCalledTimes(1);
});

it('uses a local provider double for consent, fallback, callbacks, STOP and ambiguous delivery',async()=>{
  const code='fallback-'+run;
  const {client}=await data('receptionist','get','/clients/'+clientId);
  const consent=(channel:string)=>data('receptionist','post','/clients/'+clientId+'/consent',{channel,purpose:'care_reminder',allowed:true});
  for(const channel of ['sms','whatsapp']){
    await consent(channel);
    await data('admin','post','/comms/templates',{code,channel,locale:'bn-BD',body:'Synthetic provider check',approve:true,
      ...(channel==='whatsapp'?{providerTemplate:'demo_only'}:{})});
  }
  await data('manager','post','/comms/reminders',{channel:'whatsapp',template:code});
  const pending=await connection.pool.query(`SELECT id FROM priyopet_workspace.message_jobs
    WHERE client_id=$1 AND template_code=$2 ORDER BY id`,[clientId,code]);
  expect(pending.rows.length).toBeGreaterThanOrEqual(3);
  const prioritize=(id:string)=>connection.pool.query(`UPDATE priyopet_workspace.message_jobs SET due_at=(
    SELECT least(min(due_at),now())-interval '1 day' FROM priyopet_workspace.message_jobs WHERE status='queued') WHERE id=$1`,[id]);
  const setDue=(index:number)=>prioritize(pending.rows[index].id);
  const secret=randomBytes(32).toString('hex');
  const phoneId='123456789';
  const callback=async(value:object)=>{
    const body=Buffer.from(JSON.stringify({entry:[{changes:[{value:{metadata:{phone_number_id:phoneId},...value}}]}]}));
    const signature='sha256='+createHmac('sha256',secret).update(body).digest('hex');
    return recordWhatsAppCallback(repo,{body,signature,configuredPhoneId:phoneId,webhookSecret:secret});
  };
  const send=vi.fn<Parameters<MessageTransport['send']>,ReturnType<MessageTransport['send']>>();
  send.mockResolvedValueOnce({status:'failed'}).mockResolvedValueOnce({status:'sent',reference:'mock-sms-'+run})
    .mockResolvedValueOnce({status:'sent',reference:'mock-wa-'+run}).mockResolvedValueOnce({status:'uncertain'});
  await setDue(0);
  await dispatchWorkspaceJob(repo,{send},{channels:['whatsapp'],fallbackOrder:['sms']});
  const fallback=await connection.pool.query("SELECT id FROM priyopet_workspace.message_jobs WHERE fallback_root=$1 AND channel='sms'",[pending.rows[0].id]);
  expect(fallback.rows).toHaveLength(1);
  await prioritize(fallback.rows[0].id);
  await dispatchWorkspaceJob(repo,{send},{channels:['sms']});
  await setDue(1);
  await dispatchWorkspaceJob(repo,{send},{channels:['whatsapp']});
  const delivered={statuses:[{id:'mock-wa-'+run,status:'delivered'}]};
  expect(await callback(delivered)).toBe(true);
  expect(await callback(delivered)).toBe(true);
  expect((await connection.pool.query('SELECT status FROM priyopet_workspace.message_jobs WHERE id=$1',[pending.rows[1].id])).rows[0].status).toBe('confirmed');
  await setDue(2);
  await dispatchWorkspaceJob(repo,{send},{channels:['whatsapp'],fallbackOrder:['sms']});
  expect((await connection.pool.query('SELECT status FROM priyopet_workspace.message_jobs WHERE id=$1',[pending.rows[2].id])).rows[0].status).toBe('uncertain');
  await callback({messages:[{type:'text',from:client.phone.slice(1),text:{body:'STOP'}}]});
  await setDue(3);
  await dispatchWorkspaceJob(repo,{send},{channels:['whatsapp'],fallbackOrder:['sms']});
  expect(send).toHaveBeenCalledTimes(4);
  expect((await connection.pool.query('SELECT status FROM priyopet_workspace.message_jobs WHERE id=$1',[pending.rows[3].id])).rows[0].status).toBe('blocked');
  await connection.pool.query("UPDATE priyopet_workspace.message_jobs SET status='working',claim_until=now()-interval '1 minute' WHERE id=$1",[pending.rows[4].id]);
  expect(await repo.transact(reconcileExpiredClaims)).toBeGreaterThanOrEqual(1);
  expect(await repo.transact(reconcileExpiredClaims)).toBe(0);
});

it('subscribes only the manager to an inventory digest and checks the local alert content',async()=>{
  vi.stubEnv('PRIYOPET_SQL_INVENTORY_DIGEST_APPROVED','1');
  vi.stubEnv('PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED','1');
  await call('receptionist','patch','/inventory/digest',{subscribed:true}).expect(403);
  await call('manager','patch','/inventory/digest',{subscribed:true}).expect(200);
  await repo.transact(queueInventoryDigests);
  const actor=await connection.pool.query('SELECT id FROM priyopet_identity.accounts WHERE email=$1',['manager.'+run+'@example.test']);
  await connection.pool.query(`UPDATE priyopet_workspace.inventory_digest_jobs SET due_at=(
    SELECT least(min(due_at),now())-interval '1 day' FROM priyopet_workspace.inventory_digest_jobs WHERE status='queued')
    WHERE manager_id=$1`,[actor.rows[0].id]);
  const send=vi.fn<Parameters<MessageTransport['send']>,ReturnType<MessageTransport['send']>>(async()=>({status:'sent'}));
  await dispatchInventoryDigest(repo,{send});
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0].channel).toBe('email');
  expect(send.mock.calls[0][0].body).toContain('R8-'+run.toUpperCase());
  await call('manager','patch','/inventory/digest',{subscribed:false}).expect(200);
});

it('dispatches authorized invoice and prescription attachments only to the verified private recipient',async()=>{
  const template='document-'+run;
  vi.stubEnv('PRIYOPET_SQL_DOCUMENT_DELIVERY_APPROVED','1');
  vi.stubEnv('PRIYOPET_SQL_DOCUMENT_DELIVERY_TTL_MINUTES','10');
  vi.stubEnv('PRIYOPET_SQL_INVOICE_DELIVERY_TEMPLATE',template);
  vi.stubEnv('PRIYOPET_SQL_PRESCRIPTION_DELIVERY_TEMPLATE',template);
  await data('admin','post','/comms/templates',{code:template,channel:'email',locale:'bn-BD',body:'Synthetic private file',approve:true});
  const invoice='/invoices/'+invoiceId+'/delivery';
  const document='/prescriptions/'+rxId+'/delivery';
  const request={channel:'email',verifiedRecipient:true};
  await call('receptionist','post',invoice,request).expect(403);
  await data('receptionist','post','/clients/'+clientId+'/consent',{channel:'email',purpose:'operational',allowed:true});
  await call('desk','post',invoice,request).expect(404);
  await call('receptionist','post',document,request).expect(403);
  const queued=await data('receptionist','post',invoice,request,202);
  const prescription=await data('doctor','post',document,request,202);
  expect((await data('doctor','post',document,request,202)).id).toBe(prescription.id);
  const send=vi.fn<Parameters<MessageTransport['send']>,ReturnType<MessageTransport['send']>>(async()=>({status:'sent'}));
  await connection.pool.query(`UPDATE priyopet_workspace.message_jobs SET due_at=(
    SELECT least(min(due_at),now())-interval '1 day' FROM priyopet_workspace.message_jobs WHERE status='queued')
    WHERE id=ANY($1::uuid[])`,[[queued.id,prescription.id]]);
  for(let i=0;i<2;i++)await dispatchWorkspaceJob(repo,{send},{channels:['email']});
  expect(send.mock.calls.map(([message])=>message.document?.filename).sort()).toEqual(['invoice.pdf','prescription.pdf']);
  for(const [message] of send.mock.calls){
    expect(message.destination).toBe('guardian.'+run+'@example.test');
    expect(message.document?.content.subarray(0,4).toString()).toBe('%PDF');
  }
  const consumed=await connection.pool.query('SELECT count(*)::int AS count FROM priyopet_workspace.document_delivery_payloads WHERE job_id=ANY($1::uuid[])',[[queued.id,prescription.id]]);
  expect(consumed.rows[0].count).toBe(0);
});

it('enforces the configured HTTPS origin on hosted cookie mutations', async () => {
  const repository = createPostgresIdentityRepository(connection.pool);
  const auth = createIdentityService(repository, { accessKey: randomBytes(32), mfaEncryptionKey: randomBytes(32) }, { workspaceStaff: true });
  const hostedOrigin = 'https://clinic-preview.vercel.app';
  const hosted = createPostgresApplication({ identity:{auth,repository},repository:repo,origin:hostedOrigin,ready:async()=>true,vercel:true });
  const credentials = { email:'receptionist.'+run+'@example.test', password };
  await request(hosted).post('/api/admin/auth/login').send(credentials).expect(400);
  await request(hosted).post('/api/admin/auth/login').set('X-Forwarded-Proto','https').send(credentials).expect(403);
  const response = await request(hosted).post('/api/admin/auth/login').set('X-Forwarded-Proto','https')
    .set('Origin',hostedOrigin).send(credentials).expect(200);
  const cookie = (response.headers['set-cookie'] as unknown as string[])[0];
  expect(cookie).toContain('__Secure-priyoPgStaffRefresh=');
  expect(cookie).toContain('Path=/api/admin/auth');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).not.toContain('Domain=');
  const refresh = () => request(hosted).post('/api/admin/auth/refresh').set('X-Forwarded-Proto','https').set('Cookie',cookie.split(';')[0]);
  await refresh().set('Origin','https://unrelated-preview.vercel.app').expect(403);
  await refresh().set('Origin',hostedOrigin).expect(200);
});

it('admits one authenticated scheduled request at a time and resumes after an expired claim', async () => {
  const secret = randomBytes(25).toString('hex');
  const task = 'round08-' + run;
  const repository = createPostgresIdentityRepository(connection.pool);
  const auth = createIdentityService(repository, { accessKey: randomBytes(32), mfaEncryptionKey: randomBytes(32) }, { workspaceStaff: true });
  let started!: () => void;
  let complete!: () => void;
  const firstEntered = new Promise<void>(resolve => { started = resolve; });
  const firstBarrier = new Promise<void>(resolve => { complete = resolve; });
  const scheduled = vi.fn(async () => {
    started();
    await firstBarrier;
    return [{ task, failed:false, processed:1 }];
  });
  const hosted = createPostgresApplication({identity:{repository,auth},
    repository:repo, origin, ready:async()=>true, scheduled:serverlessMaintenance(repo,secret,scheduled,task)});
  const start = () => request(hosted).get('/api/internal/maintenance').set('Authorization','Bearer '+secret);
  await request(hosted).get('/api/internal/maintenance').expect(401);
  await connection.pool.query("INSERT INTO priyopet_workspace.automation_leases VALUES($1,$2,now()-interval '1 minute')",[task,randomUUID()]);
  const original = start().expect(200).then(result => result);
  try {
    await Promise.race([firstEntered,original.then(()=>{throw new Error('The scheduled task did not enter its claimed execution');})]);
    const other = await start().expect(202);
    expect(other.body.data.status).toBe('running');
  } finally {
    complete();
  }
  await original;
  expect(scheduled).toHaveBeenCalledTimes(1);
  await start().expect(200);
  expect(scheduled).toHaveBeenCalledTimes(2);
});

it('gates private direct uploads by staff and record and completes a signed intent exactly once', async () => {
  const repository = createPostgresIdentityRepository(connection.pool);
  const auth = createIdentityService(repository, { accessKey: randomBytes(32), mfaEncryptionKey: randomBytes(32) }, { workspaceStaff: true });
  const read = vi.fn(async()=>png);
  const putCopy=vi.fn(async()=>undefined);
  const sign=vi.fn(async()=> 'https://s3.us-east-005.backblazeb2.com/priyopet-medical-staging/attachments/fixture');
  const hosted = createPostgresApplication({identity:{repository,auth},repository:repo,origin,ready:async()=>true,
    privateUploads:{grant:async()=>({url:'https://storage.example.test/fixture',headers:{}}),read},
    privateObjects:{name:'b2-staging',put:putCopy,read:async()=>png,signedDownload:sign} });
  const login = async (role: 'receptionist'|'desk') => (await request(hosted).post('/api/admin/auth/login')
    .send({email:role+'.'+run+'@example.test',password}).expect(200)).body.data.accessToken as string;
  const token = await login('receptionist');
  const other = await login('desk');
  const route = workspace+'/pets/'+petId+'/files/upload-intent';
  const identityHeader = (access: string) => 'Bearer '+access;
  const input = {kind:'pet_photo',mediaType:'image/png',bytes:png.length,checksum:createHash('sha256').update(png).digest('hex')};
  await request(hosted).post(route).set('Authorization',identityHeader(token)).send({...input,bytes:5*1024*1024+1}).expect(400);
  const grant = await request(hosted).post(route).set('Authorization',identityHeader(token)).send(input).expect(201);
  const id = grant.body.data.id;
  const finish = route+'/'+id+'/complete';
  await request(hosted).post(finish).set('Authorization',identityHeader(other)).expect(404);
  putCopy.mockRejectedValueOnce(new Error('Synthetic object store unavailable'));
  await request(hosted).post(finish).set('Authorization',identityHeader(token)).expect(503);
  expect((await connection.pool.query('SELECT 1 FROM priyopet_workspace.private_files WHERE id=$1',[id])).rowCount).toBe(0);
  await Promise.all([1,2].map(()=>request(hosted).post(finish).set('Authorization',identityHeader(token)).expect(201)));
  expect(read).toHaveBeenCalledTimes(2);
  expect(putCopy).toHaveBeenCalledTimes(2);
  expect((await connection.pool.query('SELECT bytes FROM priyopet_workspace.private_files WHERE id=$1',[id])).rows)
    .toEqual([{bytes:png.length}]);
  const file=workspace+'/files/'+id;
  const key=(await request(hosted).post(file+'/grant').set('Authorization',identityHeader(token)).expect(200)).body.data.token;
  await request(hosted).post(file+'/download').set('Authorization',identityHeader(other)).send({token:key,transport:'signed'}).expect(404);
  const signed=await request(hosted).post(file+'/download').set('Authorization',identityHeader(token)).send({token:key,transport:'signed'}).expect(200);
  expect(signed.body.data.expiresIn).toBe(45);
  await request(hosted).post(file+'/download').set('Authorization',identityHeader(token)).send({token:key,transport:'signed'}).expect(404);
  expect(sign).toHaveBeenCalledTimes(1);
});

async function withWorkspaceSetting(key:string,run:()=>Promise<void>) {
  const pool=connection.pool;
  const {rows:[previous]}=await pool.query('SELECT * FROM priyopet_workspace.workspace_settings WHERE key=$1',[key]);
  try {await run();}
  finally {
    await pool.query('DELETE FROM priyopet_workspace.workspace_settings WHERE key=$1',[key]);
    if(previous)await pool.query(`INSERT INTO priyopet_workspace.workspace_settings(key,value,revision,updated_by,updated_at)
      VALUES($1,$2::jsonb,$3,$4,$5)`,[key,JSON.stringify(previous.value),previous.revision,previous.updated_by,previous.updated_at]);
  }
}

it('saves resumable setup progress and rejects a stale or unauthorized update',async()=>{
  await withWorkspaceSetting('setup_progress',async()=>{
    const path='/settings/setup-progress';
    await call('manager','get',path).expect(403);
    const current=await data('admin','get',path);
    const next={step:'payments',reviewed:[],skipped:['website']};
    await data('admin','patch',path,{revision:current.revision,value:next});
    await call('admin','patch',path,{revision:current.revision,value:{...next,step:'policies'}}).expect(409);
    const persisted=await data('superadmin','get',path);
    expect(persisted.value).toEqual(next);
    await call('admin','patch',path,{revision:persisted.revision,value:{...next,skipped:['clinic']}}).expect(400);
  });
});

it('updates ordinary service prices while keeping draft snapshots and applies the approved financial limits',async()=>{
  await withWorkspaceSetting('operating_policy',async()=>{
    const policyPath='/settings/operating-policy';
    const old=await data('admin','get',policyPath);
    expect(old.deliveryConfigured).toEqual({email:false,sms:false,whatsapp:false});
    const value={...old.value,invoicePrefix:'FIXTURE',invoicePrint:'thermal',maximumDiscountBps:1000,
      maximumRefundMinor:'1000',expiryAlertDays:65,allowOnlineRegistration:false};
    await call('admin','patch',policyPath,{revision:old.revision,value}).expect(403);
    await call('superadmin','patch',policyPath,{revision:old.revision,value:{...value,expiryAlertDays:59}}).expect(400);
    const updated=await data('superadmin','patch',policyPath,{revision:old.revision,value});
    expect(updated.value.expiryAlertDays).toBe(65);
    expect(updated.deliveryConfigured.sms).toBe(false);
    await request(app).post('/api/customer/auth/register').send({name:'Blocked fixture',email:'paused.'+run+'@example.test',password}).expect(403);
    expect((await data('receptionist','get','/preferences')).invoicePrint).toBe('thermal');

    const service=await data('admin','post','/services',{code:'CFG-'+run,label:'Settings fixture service',price:'100'});
    const invoices=(key:string)=>({key,clientId,lines:[{kind:'service',serviceId:service.id,quantity:1}]});
    const earlier=(await data('receptionist','post','/invoices',invoices(randomUUID()))).id;
    const {items}=await data('admin','get','/settings/services?search=Settings fixture service');
    const live=items.find((row:{id:string})=>row.id===service.id);
    expect(live).toMatchObject({active:true,price_minor:'10000'});
    const update={expected:{label:live.label,price_minor:live.price_minor,active:live.active},label:'Updated settings fixture',price:'120',active:true};
    await call('receptionist','patch','/settings/services/'+service.id,update).expect(403);
    await data('admin','patch','/settings/services/'+service.id,update);
    await call('admin','patch','/settings/services/'+service.id,update).expect(409);
    const current=(await data('receptionist','post','/invoices',invoices(randomUUID()))).id;
    expect((await data('receptionist','get','/invoices/'+current)).invoice.total_minor).toBe('12000');
    const draft=await data('receptionist','get','/invoices/'+earlier);
    expect(draft.invoice.total_minor).toBe('10000');
    const discount={lineId:draft.lines[0].id,discount:'11',reason:'Fixture limit',revision:0};
    await call('manager','patch','/invoices/'+earlier+'/discount',discount).expect(400);
    await call('manager','patch','/invoices/'+earlier+'/discount',{...discount,discount:'10'}).expect(200);
    const issued=await data('receptionist','post','/invoices/'+earlier+'/issue',{confirmed:true,revision:1},200);
    expect(issued.number).toMatch(/^FIXTURE-\d{8}-\d+$/);
    expect((await data('receptionist','get','/invoices/'+earlier)).invoice.total_minor).toBe('9000');
    await call('admin','get','/settings/storage').expect(200).expect(({body})=>expect(body.data.status).toBe('unavailable'));
  });
});

it('publishes only attested owner-selected editorial media and resolves active listings',async()=>{
  await withWorkspaceSetting('editorial_content',async()=>{
    const pool=connection.pool;
    const {rows:[actor]}=await pool.query('SELECT id FROM priyopet_identity.accounts WHERE email=$1',['admin.'+run+'@example.test']);
    const asset=randomUUID();
    const {rows:[registered]}=await pool.query(`INSERT INTO priyopet_files.assets(provider,provider_key,visibility,purpose,state,ownership,uploaded_by)
      VALUES('priyopet-local-product',$1,'public','product','Available','attested',$2) RETURNING id`,[asset,actor.id]);
    const route='/settings/editorial';
    try {
      await call('doctor','get',route).expect(403);
      const current=await data('admin','get',route);
      const homepage={heading:{en:'Fixture title',bn:'পরীক্ষার শিরোনাম'},description:{en:'',bn:''},heroImage:asset};
      await call('superadmin','patch',route+'/homepage',{revision:current.revision,homepage}).expect(409);
      const initial=await data('admin','patch',route+'/homepage',{revision:current.revision,homepage});
      await call('admin','patch',route+'/placement',{revision:initial.revision,kind:'category',target:'a'.repeat(24),asset}).expect(409);
      const {items}=await data('admin','get',route+'/targets?kind=doctor&search='+encodeURIComponent('doctor '+run));
      expect(items.some((row:{id:string})=>row.id===doctorId)).toBe(true);
      await data('admin','patch',route+'/placement',{revision:initial.revision,kind:'doctor',target:doctorId,asset});
      await request(app).get('/api/public/editorial').expect(200).expect(({body})=>expect(body.data).toMatchObject({
        heading:homepage.heading,heroImage:'/api/files/product-images/'+asset,
        placements:[{kind:'doctor',id:doctorId,image:'/api/files/product-images/'+asset}],
      }));
    } finally {await pool.query('DELETE FROM priyopet_files.assets WHERE id=$1',[registered.id]);}
  });
});

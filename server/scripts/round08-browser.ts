import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { openPostgres } from '../src/db/postgres/client.js';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { createIdentityService } from '../src/db/postgres/identity/service.js';
import { postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { campaignSchedule } from '../src/db/postgres/campaign/schedule.js';
import { createPostgresApplication } from '../src/db/postgres/application/app.js';

async function main(){
  if(process.env.NODE_ENV==='production'||process.argv[2]!=='start-fixtures')throw new Error('Explicit local fixture start required');
  const db=await openPostgres('test');
  try{
    const {rows:[guard]}=await db.pool.query(`SELECT current_setting('port') AS port,to_regclass('round08_fixture.runs') AS marker,
      EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0033_pet_intake_warning.sql') AS ready`);
    if(guard.port!=='55434'||!guard.marker||!guard.ready)throw new Error('Unexpected browser test target');
    const repository=createPostgresIdentityRepository(db.pool);
    const auth=createIdentityService(repository,{accessKey:randomBytes(32),mfaEncryptionKey:randomBytes(32)},{workspaceStaff:true});
    const commerce=postgresCommerceRepository(db.pool);
    const suffix=randomUUID().slice(0,8);
    const credentials=(name:string)=>({name:'Test '+name,email:name+'.'+suffix+'@example.test',password:randomBytes(20).toString('hex')+'Aa1!'});
    const accounts={superadmin:credentials('superadmin'),admin:credentials('admin'),doctor:credentials('doctor'),
      manager:credentials('manager'),receptionist:credentials('receptionist'),customer:credentials('customer')};
    await auth.provisionStaff({...accounts.superadmin,role:'superadmin'});
    const actor=await auth.login('staff',accounts.superadmin.email,accounts.superadmin.password);
    if(actor.kind!=='session')throw new Error('Expected isolated setup session');
    for(const role of ['admin','doctor','manager','receptionist'] as const)
      await auth.createStaff(actor.accessToken,{...accounts[role],role});
    await auth.registerCustomer(accounts.customer);
    const principal=await auth.authenticatedAccount('staff',actor.accessToken);
    const doctor=await repository.read.findEmail('staff',accounts.doctor.email);
    if(!doctor)throw new Error('Missing doctor fixture');
    const tomorrow=new Date(Date.now()+86400000+21600000).toISOString().slice(0,10);
    const campaign=campaignSchedule(commerce,{merchant:'01700000000'});
    const slug='rabies-vaccination-2026';
    const fixture={slug,title:'Synthetic campaign',sponsor:'Fixture',organizer:'Fixture clinic',venue:'Local rehearsal',
      venueMapQuery:'Dhaka',dates:[tomorrow],dailyStartTime:'09:00',slotDurationMinutes:20,maxSlotsPerDay:8,
      registrationOpensAt:new Date(Date.now()-86400000),registrationClosesAt:new Date(Date.now()+86400000)};
    const existing=await db.pool.query('SELECT id FROM priyopet_campaign.campaigns WHERE slug=$1',[slug]);
    if(!existing.rows.length)await campaign.create({realm:'staff',accountId:principal.id},fixture);
    const owner=await db.pool.query('SELECT id FROM priyopet_identity.accounts WHERE email=$1',[accounts.receptionist.email]);
    const setup=await db.pool.connect();
    try{
      await setup.query('BEGIN');
      const seeded=await setup.query("SELECT count(*)::int AS records FROM priyopet_workspace.clients WHERE name LIKE 'Round08 Search %'");
      if(!seeded.rows[0].records){
        await setup.query(`WITH created AS (
          INSERT INTO priyopet_workspace.clients(name,phone,created_by)
          SELECT 'Round08 Search '||CASE WHEN n%2=0 THEN 'অভিভাবক ' ELSE 'Guardian ' END||n,
            '+880179'||lpad(n::text,7,'0'),$1 FROM generate_series(1,12000) n RETURNING id,name,phone)
          INSERT INTO priyopet_workspace.pets(client_id,name,species,sex,created_by)
          SELECT id,CASE WHEN name LIKE '%Guardian%' THEN 'Pet ' ELSE 'পোষা ' END||right(phone,7),
            'Synthetic','unknown',$1 FROM created`,[owner.rows[0].id]);
      }
      await setup.query('ANALYZE priyopet_workspace.clients');
      await setup.query('ANALYZE priyopet_workspace.pets');
      await setup.query('COMMIT');
    }catch(error){await setup.query('ROLLBACK');throw error;}finally{setup.release();}
    const count=await db.pool.query(`SELECT count(*)::int AS clients FROM priyopet_workspace.clients WHERE name LIKE 'Round08 Search %'`);
    console.info(JSON.stringify({syntheticClients:count.rows[0].clients,port:4407}));
    await writeFile('postgres.local/round08-integration/browser-accounts.json',JSON.stringify(accounts),{mode:0o600});
    const app=createPostgresApplication({identity:{auth,repository},repository:commerce,origin:'http://127.0.0.1:5177',
      merchant:'01700000000',ready:async()=>true,documentation:{}});
    const server=app.listen(4407,'127.0.0.1');
    server.on('error',()=>{void db.close();process.exitCode=1;});
    for(const signal of ['SIGTERM','SIGINT'] as const)process.once(signal,()=>server.close(()=>{void db.close();}));
  }catch(error){await db.close();throw error;}
}
main().catch((error:unknown)=>{
  const code=(error as {code?:string}).code;
  console.error('Browser rehearsal startup failed'+(code&&/^[A-Z0-9_]+$/.test(code)?' ('+code+')':''));
  process.exitCode=1;
});

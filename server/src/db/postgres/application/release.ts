import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createPostgresIdentityRepository } from '../identity/repository.js';
import { createIdentityService } from '../identity/service.js';
import { postgresCommerceRepository } from '../commerce/repository.js';
import { createPostgresApplication } from './app.js';
import { runScheduledWorkspaceWork } from './automation.js';
import { approvedAppointmentMessaging } from './communicationQueue.js';
import { localProductFiles } from './localProductFiles.js';
import { readReleaseConfig } from './releaseConfig.js';
import { approvedB2ProductFiles } from './b2ProductFiles.js';
import { configuredPrivateObjects } from './privateObjects.js';
import { configuredPrivateUploads, isBackblazeProvider } from './privateUploadStore.js';

async function main(){
  const mode=process.argv[2]??'api';
  if(!['api','schedule'].includes(mode))throw new Error('Invalid release service');
  const config=readReleaseConfig(process.env);
  const {caFile,...db}=config.database;
  const ca=await readFile(caFile,'utf8');
  approvedAppointmentMessaging();
  const pool=new pg.Pool({...db,ssl:{ca,rejectUnauthorized:true},
    application_name:'priyopet-release-'+mode,connectionTimeoutMillis:5000,
    statement_timeout:30000,idle_in_transaction_session_timeout:35000,lock_timeout:5000});
  pool.on('error',()=>console.error('Release database connection unavailable'));
  const schemaReady=async()=>{
    try{
      const {rows}=await pool.query<{ok:boolean}>(`SELECT current_database()=$1 AND current_user=$2
        AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
        AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'priyopet_%' AND pg_has_role(n.nspowner,'MEMBER'))
        AND EXISTS(SELECT 1 FROM priyopet_environment.release_identity WHERE profile=$3)
        AND EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)
        AND to_regclass('priyopet_sales.orders') IS NOT NULL
        AND to_regclass('priyopet_campaign.campaigns') IS NOT NULL
        AND ($3='staging' OR NOT EXISTS(SELECT 1 FROM priyopet_identity.accounts WHERE lower(email) LIKE '%@example.test'))
        AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0033_pet_intake_warning.sql') AS ok
        FROM pg_roles r WHERE r.rolname=current_user`,[db.database,db.user,config.profile]);
      return rows[0]?.ok===true;
    }catch{return false;}
  };
  try{
    if(!await schemaReady())throw new Error('Release database verification failed');
    const repository=postgresCommerceRepository(pool);
    if(mode==='schedule'){
      if(process.env.PRIYOPET_SQL_BACKGROUND_APPROVED!=='1')throw new Error('Scheduler requires approval');
      const stop=new AbortController();
      for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>stop.abort());
      while(!stop.signal.aborted){
        try{await runScheduledWorkspaceWork(repository);}catch{console.error('Scheduled workspace cycle failed');}
        await delay(30000,undefined,{signal:stop.signal}).catch(()=>undefined);
      }
      await pool.end();
      return;
    }
    const identity=createPostgresIdentityRepository(pool);
    const files=localProductFiles(repository,config.origin);
    const production=config.profile==='production';
    const b2=production?approvedB2ProductFiles(repository,config.origin,process.env):undefined;
    const privateObjects=configuredPrivateObjects(process.env,config.profile);
    const privateUploads=configuredPrivateUploads(process.env,config.profile);
    const app=createPostgresApplication({repository,identity:{repository:identity,
      auth:createIdentityService(identity,config.identity,{workspaceStaff:true,enforceAdministratorMfa:true})},
      origin:config.origin,httpsProxy:true,ready:schemaReady,merchant:config.merchant,campaignRegistration:config.campaignRegistration,
      allowBusinessPayments:production,privateUploads,
      privateObjects:isBackblazeProvider(process.env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER)||process.env.PRIYOPET_SQL_PRIVATE_OBJECT_READ_APPROVED==='1'?privateObjects:null,
      storageUsage:b2?.usage,
      documentLogo:b2?.readLogo,
      files:files.router,b2Files:b2?.router,provider:production?b2?.provider:files.provider,localProductOrigin:files.mediaOrigin});
    const server=app.listen(config.apiPort,'127.0.0.1',()=>console.info('PriyoPet release API listening on loopback'));
    let stopping=false;
    const stop=()=>{
      if(stopping)return;
      stopping=true;
      server.close(()=>{void pool.end();});
      const timeout=setTimeout(()=>server.closeAllConnections(),15000);
      timeout.unref();
    };
    server.once('error',()=>{process.exitCode=1;stop();});
    for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,stop);
  }catch(error){await pool.end();throw error;}
}
void main().catch(()=>{console.error('PriyoPet release service did not start. Check the approved release profile and TLS database readiness.');process.exitCode=1;});

import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { createPostgresIdentityRepository } from '../identity/repository.js';
import { createIdentityService } from '../identity/service.js';
import { postgresCommerceRepository } from '../commerce/repository.js';
import { createPostgresApplication } from './app.js';
import { approvedAppointmentMessaging } from './communicationQueue.js';
import { latestWorkspaceMigration } from '../workspaceMigrations.js';
import { localProductFiles } from './localProductFiles.js';
import { approvedB2ProductFiles,b2ProductFiles } from './b2ProductFiles.js';
import { createB2Media } from './b2Media.js';
import { previewB2Configuration } from './b2Preview.js';
import { readVercelReleaseConfig } from './neonConfig.js';
import { serverlessMaintenance } from './serverlessMaintenance.js';
import { configuredPrivateUploads,createPrivateUploadStore,isBackblazeProvider } from './privateUploadStore.js';
import { configuredPrivateObjects,createB2PrivateObjects } from './privateObjects.js';
import { configuredVercelProviders } from './vercelProviders.js';
import { recordAutomation } from './automation.js';
import { runWorkspaceDispatchBatch } from './business.js';

function optionalIntegration<T>(label: string, load: () => T) {
  try {
    return load();
  } catch {
    console.warn('PriyoPet optional integration unavailable: ' + label);
    return undefined;
  }
}

export async function initializeVercelApplication(env = process.env) {
  const config = readVercelReleaseConfig(env);
  const readOnly = config.mode === 'candidate';
  const preview=config.mode==='staging'?await previewB2Configuration(env).catch(()=>{
    console.warn('PriyoPet temporary storage verification key was rejected');return undefined;
  }):undefined;
  const backblaze=isBackblazeProvider(env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER);
  if (!readOnly) approvedAppointmentMessaging();
  const privateObjects=preview?createB2PrivateObjects(preview,'b2-verification-round941'):
    readOnly?null:optionalIntegration('private objects',()=>configuredPrivateObjects(env,config.profile))??null;
  const privateUploads = preview?createPrivateUploadStore(preview):readOnly || (backblaze && !privateObjects) ? undefined :
    optionalIntegration('private uploads', () => configuredPrivateUploads(env, config.profile));
  const providers = readOnly ? undefined : optionalIntegration('communication providers', () => configuredVercelProviders(env, config.mode === 'live'));
  const pool = new pg.Pool(config.database);
  pool.on('error', () => console.error('PriyoPet database connection unavailable'));
  attachDatabasePool(pool);

  async function ready() {
    try {
      const query = {
        text: `SELECT current_database()=$1 AND current_user=$2
          AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
          AND NOT EXISTS(SELECT 1 FROM pg_roles elevated WHERE elevated.rolname='neon_superuser' AND pg_has_role(elevated.oid,'MEMBER'))
          AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'priyopet_%' AND pg_has_role(n.nspowner,'MEMBER'))
          AND (NOT $4::boolean OR (NOT has_database_privilege(current_database(),'CREATE')
            AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'priyopet_%' AND has_schema_privilege(n.oid,'CREATE'))
            AND NOT EXISTS(SELECT 1 FROM pg_class t JOIN pg_namespace s ON s.oid=t.relnamespace
              WHERE t.relkind IN ('r','p','v','m','f') AND (s.nspname LIKE 'priyopet_%' OR s.nspname IN ('priyopet','drizzle'))
              AND (has_table_privilege(t.oid,'INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(t.oid,'INSERT,UPDATE')))))
          AND (SELECT count(*)=1 AND bool_and(profile=$3) FROM priyopet_environment.release_identity)
          AND (SELECT count(*) FROM pg_extension WHERE extname IN ('btree_gist','pg_trgm'))=2
          AND current_setting('statement_timeout')::interval BETWEEN interval '5 seconds' AND interval '35 seconds'
          AND current_setting('lock_timeout')::interval BETWEEN interval '1 second' AND interval '10 seconds'
          AND current_setting('idle_in_transaction_session_timeout')::interval BETWEEN interval '10 seconds' AND interval '55 seconds'
          AND to_regclass('priyopet_sales.orders') IS NOT NULL
          AND to_regclass('priyopet_campaign.campaigns') IS NOT NULL
          AND to_regclass('priyopet_workspace.automation_leases') IS NOT NULL
          AND ($3='staging' OR NOT EXISTS(SELECT 1 FROM priyopet_identity.accounts WHERE lower(email) LIKE '%@example.test'))
          AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name=$5) AS ready
          FROM pg_roles r WHERE r.rolname=current_user`,
        values: [config.database.database, config.database.user, config.profile, readOnly,
          readOnly ? '0036_customer_locale.sql' : latestWorkspaceMigration],
        query_timeout: 5000,
      };
      const { rows } = await pool.query<{ ready: boolean }>(query);
      return rows[0]?.ready === true;
    } catch {
      return false;
    }
  }
  try {
    if (!await ready()) throw new Error('Neon runtime identity or schema is unavailable');
    const repository = postgresCommerceRepository(pool);
    const identity = createPostgresIdentityRepository(pool);
    const files = localProductFiles(repository, config.origin);
    const b2 = config.mode==='live'?optionalIntegration('public object storage',()=>approvedB2ProductFiles(repository,config.origin,env)):undefined;
    const previewFiles=preview?b2ProductFiles(repository,config.origin,createB2Media(preview)):undefined;
    const dispatch = providers?.dispatch;
    return createPostgresApplication({
      repository,
      identity: { repository: identity, auth: createIdentityService(identity, config.identity, {
        workspaceStaff: true, enforceAdministratorMfa: true,
      }) },
      vercel: true, readOnly, ready, origin: config.origin, merchant: config.merchant,
      allowBusinessPayments:config.mode==='live',
      campaignRegistration: config.campaignRegistration, privateUploads,
      privateObjects:preview||backblaze||env.PRIYOPET_SQL_PRIVATE_OBJECT_READ_APPROVED==='1'?privateObjects:null,
      whatsappReceiver: providers?.whatsappReceiver, smsReceiverSecret: providers?.smsReceiverSecret,
      deliveryChannels:config.cronSecret ? dispatch?.policy.channels : undefined,
      scheduled: config.cronSecret ? serverlessMaintenance(repository, config.cronSecret) : undefined,
      delivery: config.cronSecret && dispatch ? serverlessMaintenance(repository, config.cronSecret, async repo => [
        await recordAutomation(repo, 'hosted_dispatch', () => runWorkspaceDispatchBatch(repo, dispatch.transport, dispatch.policy, 1)),
      ], 'serverless_delivery') : undefined,
      files: files.router, b2Files:(b2??previewFiles)?.router, provider: config.mode==='live'?b2?.provider:previewFiles?.provider??files.provider,
      localProductOrigin: files.mediaOrigin,
      storageUsage:b2?.usage,
      documentLogo:(b2??previewFiles)?.readLogo,
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

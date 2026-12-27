import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { createPostgresIdentityRepository } from '../identity/repository.js';
import { createIdentityService } from '../identity/service.js';
import { postgresCommerceRepository } from '../commerce/repository.js';
import { createPostgresApplication } from './app.js';
import { approvedAppointmentMessaging } from './communicationQueue.js';
import { localProductFiles } from './localProductFiles.js';
import { readVercelReleaseConfig } from './neonConfig.js';
import { serverlessMaintenance } from './serverlessMaintenance.js';
import { configuredPrivateUploads } from './privateUploadStore.js';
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
  approvedAppointmentMessaging();
  const privateUploads = optionalIntegration('private uploads', () => configuredPrivateUploads(env, config.profile));
  const providers = optionalIntegration('communication providers', () => configuredVercelProviders(env, config.profile === 'production'));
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
          AND (SELECT count(*)=1 AND bool_and(profile=$3) FROM priyopet_environment.release_identity)
          AND (SELECT count(*) FROM pg_extension WHERE extname IN ('btree_gist','pg_trgm'))=2
          AND current_setting('statement_timeout')::interval BETWEEN interval '5 seconds' AND interval '35 seconds'
          AND current_setting('lock_timeout')::interval BETWEEN interval '1 second' AND interval '10 seconds'
          AND current_setting('idle_in_transaction_session_timeout')::interval BETWEEN interval '10 seconds' AND interval '55 seconds'
          AND to_regclass('priyopet_sales.orders') IS NOT NULL
          AND to_regclass('priyopet_campaign.campaigns') IS NOT NULL
          AND to_regclass('priyopet_workspace.automation_leases') IS NOT NULL
          AND ($3='staging' OR NOT EXISTS(SELECT 1 FROM priyopet_identity.accounts WHERE lower(email) LIKE '%@example.test'))
          AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0035_private_upload_intents.sql') AS ready
          FROM pg_roles r WHERE r.rolname=current_user`,
        values: [config.database.database, config.database.user, config.profile],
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
    const dispatch = providers?.dispatch;
    return createPostgresApplication({
      repository,
      identity: { repository: identity, auth: createIdentityService(identity, config.identity, {
        workspaceStaff: true, enforceAdministratorMfa: true,
      }) },
      vercel: true, ready, origin: config.origin, merchant: config.merchant,
      campaignRegistration: config.campaignRegistration, privateUploads,
      whatsappReceiver: providers?.whatsappReceiver, smsReceiverSecret: providers?.smsReceiverSecret,
      scheduled: config.cronSecret ? serverlessMaintenance(repository, config.cronSecret) : undefined,
      delivery: config.cronSecret && dispatch ? serverlessMaintenance(repository, config.cronSecret, async repo => [
        await recordAutomation(repo, 'hosted_dispatch', () => runWorkspaceDispatchBatch(repo, dispatch.transport, dispatch.policy, 1)),
      ], 'serverless_delivery') : undefined,
      files: files.router, provider: files.provider, localProductOrigin: files.mediaOrigin,
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

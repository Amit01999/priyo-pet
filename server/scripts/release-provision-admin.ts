import pg from 'pg';
import { z } from 'zod';
import { readVercelReleaseConfig } from '../src/db/postgres/application/neonConfig.js';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { createIdentityService } from '../src/db/postgres/identity/service.js';

async function main() {
  const action = process.argv[2] ?? 'inspect';
  if (action === 'inspect') {
    console.info(JSON.stringify({ dryRun:true, purpose:'first named superadmin', existingAccountsArePreserved:true }));
    return;
  }
  const config = readVercelReleaseConfig(process.env);
  const operator = z.object({
    PRIYOPET_PROVISION_ADMIN_NAME: z.string().trim().min(2).max(120),
    PRIYOPET_PROVISION_ADMIN_EMAIL: z.string().email(),
    PRIYOPET_PROVISION_ADMIN_PASSWORD: z.string().min(16).max(72),
  }).parse(process.env);
  const fixture = operator.PRIYOPET_PROVISION_ADMIN_EMAIL.toLowerCase().endsWith('@example.test');
  if (action !== 'apply' || config.mode === 'candidate' || process.env.PRIYOPET_PROVISION_APPROVED !== config.profile ||
      fixture !== (config.profile === 'staging')) throw new Error('Provisioning approval or account profile did not match');

  const pool = new pg.Pool({ ...config.database, max:2 });
  const lock = await pool.connect().catch(async error => { await pool.end(); throw error; });
  try {
    await lock.query('BEGIN');
    const {rows} = await lock.query<{ ok:boolean }>(`SELECT current_database()=$1 AND current_user=$2
      AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'priyopet_%' AND pg_has_role(n.nspowner,'MEMBER'))
      AND (SELECT count(*)=1 AND bool_and(profile=$3) FROM priyopet_environment.release_identity)
      AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0035_private_upload_intents.sql') AS ok
      FROM pg_roles r WHERE r.rolname=current_user`, [config.database.database,config.database.user,config.profile]);
    if (!rows[0]?.ok) throw new Error('Provisioning database did not match');
    await lock.query('SELECT pg_advisory_xact_lock(30901,35)');
    const prior = await lock.query("SELECT 1 FROM priyopet_identity.accounts WHERE realm='staff' AND staff_role='superadmin' LIMIT 1");
    if (prior.rows.length) throw new Error('First administrator already exists');
    const identity = createPostgresIdentityRepository(pool);
    const auth = createIdentityService(identity,config.identity,{workspaceStaff:true,enforceAdministratorMfa:true});
    await auth.provisionStaff({name:operator.PRIYOPET_PROVISION_ADMIN_NAME,email:operator.PRIYOPET_PROVISION_ADMIN_EMAIL,
      password:operator.PRIYOPET_PROVISION_ADMIN_PASSWORD,role:'superadmin'});
    await lock.query('COMMIT');
    console.info(JSON.stringify({ profile:config.profile, created:true, mfaEnrollmentRequired:true }));
  } finally {
    lock.release(true);
    await pool.end();
  }
}

void main().catch(() => {
  console.error('Release administrator provisioning stopped. Check the target approval, existing privileged accounts and required settings.');
  process.exitCode = 1;
});

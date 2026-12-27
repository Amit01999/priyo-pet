import { openPostgres } from '../client.js';
import { postgresCommerceRepository } from '../commerce/repository.js';
import { createPostgresIdentityRepository } from '../identity/repository.js';
import { createIdentityService } from '../identity/service.js';
import { createPostgresApplication } from './app.js';
import { localProductFiles } from './localProductFiles.js';
import { approvedAppointmentMessaging } from './communicationQueue.js';
import type { WhatsAppReceiver } from './messageTransports.js';

function requiredKey(name: string): Buffer {
  const value = process.env[name];
  if (!value || !/^[a-f\d]{64}$/i.test(value)) throw new Error(name + ' must contain a dedicated 32-byte hex key');
  return Buffer.from(value, 'hex');
}

async function main() {
  if (process.env.PRIYOPET_SQL_ISOLATED !== '1' || process.env.NODE_ENV === 'production') {
    throw new Error('The isolated application requires PRIYOPET_SQL_ISOLATED=1 and a local runtime.');
  }
  approvedAppointmentMessaging();
  const settings = { accessKey: requiredKey('PRIYOPET_SQL_ACCESS_KEY'), mfaEncryptionKey: requiredKey('PRIYOPET_SQL_MFA_KEY') };
  const policy = { workspaceStaff: true, enforceAdministratorMfa: process.env.PRIYOPET_SQL_TOTP_APPROVED === '1' };
  const merchant = process.env.PRIYOPET_SQL_FIXTURE_MERCHANT;
  const whatsappReceiver:WhatsAppReceiver|undefined=process.env.PRIYOPET_SQL_SANDBOX_WEBHOOK_APPROVED==='1'?{
    phoneNumberId:process.env.PRIYOPET_SQL_SANDBOX_META_PHONE_ID??'',webhookSecret:process.env.PRIYOPET_SQL_SANDBOX_META_WEBHOOK_SECRET??'',
    verifyToken:process.env.PRIYOPET_SQL_SANDBOX_META_VERIFY_TOKEN??'',
  }:undefined;
  if (merchant && merchant !== '01700000000') throw new Error('Use only the generated fixture merchant number in this runtime.');
  const connection = await openPostgres('dev');
  try {
    async function ready() {
      try {
        const result = await connection.pool.query<{ ready: boolean }>(
          `SELECT to_regclass('priyopet_identity.accounts') IS NOT NULL
            AND to_regclass('priyopet_commerce.products') IS NOT NULL
            AND to_regclass('priyopet_sales.orders') IS NOT NULL
            AND to_regnamespace('priyopet_campaign') IS NOT NULL
            AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0033_pet_intake_warning.sql') AS ready`,
        );
        return result.rows[0]?.ready === true;
      } catch {
        return false;
      }
    }
    if (!await ready()) throw new Error('Apply the local PriyoPet PostgreSQL migrations before startup.');
    const repository = createPostgresIdentityRepository(connection.pool);
    const auth = createIdentityService(repository, settings, policy);
    const commerce = postgresCommerceRepository(connection.pool);
    const files = localProductFiles(commerce);
    const app = createPostgresApplication({ identity: { auth, repository },
      repository: commerce, origin: 'http://127.0.0.1:5176', ready, merchant,whatsappReceiver,
      smsReceiverSecret:process.env.PRIYOPET_SQL_SANDBOX_SMS_WEBHOOK_APPROVED==='1'?process.env.PRIYOPET_SQL_SANDBOX_SMS_WEBHOOK_SECRET??'':undefined,
      documentation:process.env.PRIYOPET_SQL_API_DOCS_APPROVED==='1'?{swaggerUi:process.env.PRIYOPET_SQL_SWAGGER_UI_DIR}:undefined,
      provider: files.provider, files: files.router, localProductOrigin:files.mediaOrigin });
    const server = app.listen(4406, '127.0.0.1', () => console.info('PriyoPet PostgreSQL listening on http://127.0.0.1:4406'));
    server.on('error', () => { void connection.close(); process.exitCode = 1; });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => server.close(() => { void connection.close(); }));
    }
  } catch (err) {
    await connection.close();
    throw err;
  }
}

void main().catch((error: unknown) => {
  const errorText = error instanceof Error ? error.message : '';
  const safe = /^(?:PRIYOPET_SQL_|The isolated application|Apply the local|Use only)/.test(errorText);
  console.error(safe ? errorText : 'Could not start the isolated PostgreSQL application. Check the local profile and application configuration.');
  process.exitCode = 1;
});

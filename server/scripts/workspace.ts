import { migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';
import { openPostgres } from '../src/db/postgres/client.js';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { createIdentityService } from '../src/db/postgres/identity/service.js';
import { postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { queuePreventiveReminders, reconcileExpiredClaims, reminderChoice } from '../src/db/postgres/application/communicationQueue.js';
import { refreshSharedStock } from '../src/db/postgres/application/stockReconciliation.js';
import { queueInventoryDigests } from '../src/db/postgres/application/inventoryDigest.js';

async function main() {
  const command = process.argv[2];
  if (process.env.PRIYOPET_SQL_ISOLATED !== '1' || process.env.NODE_ENV === 'production' ||
    !['migrate','admin','schedule-communications','schedule-inventory-digest','refresh-shared-stock'].includes(command??'')) throw new Error('Select a local workspace command');
  const { pool, close } = await openPostgres('dev');
  try {
    if(command==='schedule-inventory-digest') {
      console.info(JSON.stringify(await postgresCommerceRepository(pool).transact(queueInventoryDigests)));
      return;
    }
    if(command==='refresh-shared-stock') {
      if(process.env.PRIYOPET_SQL_SHARED_STOCK_APPROVED!=='1') throw new Error('Shared inventory policy requires approval');
      console.info(JSON.stringify({checked:await refreshSharedStock(postgresCommerceRepository(pool))}));
      return;
    }
    if(command==='schedule-communications') {
      if(process.env.PRIYOPET_SQL_REMINDER_POLICY_APPROVED!=='1') throw new Error('Reminders require approved policy');
      const input=reminderChoice.parse({channel:process.env.PRIYOPET_SQL_REMINDER_CHANNEL,template:process.env.PRIYOPET_SQL_REMINDER_TEMPLATE});
      const result=await postgresCommerceRepository(pool).transact(async tx=>({
        queued:await queuePreventiveReminders(tx,input),requiresReview:await reconcileExpiredClaims(tx),
      }));
      console.info(JSON.stringify(result));
      return;
    }
    if (command === 'admin') {
      const name = process.env.PRIYOPET_SQL_BOOTSTRAP_NAME;
      const email = process.env.PRIYOPET_SQL_BOOTSTRAP_EMAIL;
      const password = process.env.PRIYOPET_SQL_BOOTSTRAP_PASSWORD;
      const a = process.env.PRIYOPET_SQL_ACCESS_KEY;
      const b = process.env.PRIYOPET_SQL_MFA_KEY;
      if (!(name && email?.endsWith('@example.test') && password && a && b)) throw new Error('Missing synthetic bootstrap fields');
      const service = createIdentityService(createPostgresIdentityRepository(pool), { accessKey: Buffer.from(a, 'hex'), mfaEncryptionKey: Buffer.from(b, 'hex') });
      await service.provisionStaff({ name, email, password, role: 'superadmin' });
      console.info('Synthetic workspace administrator created.');
      return;
    }
    await migrateWorkspace(pool);
    console.info('Local workspace migrations applied.');
  } finally {
    await close();
  }
}

void main().catch(() => {
  console.error('Local workspace command failed. Check the dedicated PostgreSQL profile, migration prerequisites and synthetic bootstrap configuration.');
  process.exitCode = 1;
});

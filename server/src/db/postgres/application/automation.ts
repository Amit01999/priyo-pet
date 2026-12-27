import {sql} from 'drizzle-orm';
import type {CommerceRepository,Scope} from '../commerce/repository.js';
import {queuePreventiveReminders,reconcileExpiredClaims,reminderChoice} from './communicationQueue.js';
import {queueInventoryDigests} from './inventoryDigest.js';
import {refreshSharedStock} from './stockReconciliation.js';
import {withBusinessActor} from '../auditContext.js';
import {configuredPrivateObjects,synchronizePrivateObjects} from './privateObjects.js';

type RecurringTask='preventive_reminders'|'inventory_digest';

async function daily(repository:CommerceRepository,task:RecurringTask,run:(tx:Scope)=>Promise<number>) {
  return repository.transact(async tx=>{
    const {rows}=await tx.db.execute<{business_day:string}>(sql`INSERT INTO priyopet_workspace.automation_runs(task,business_day)
      SELECT ${task},(now() AT TIME ZONE 'Asia/Dhaka')::date
      WHERE (now() AT TIME ZONE 'Asia/Dhaka')::time>=time '09:00'
      ON CONFLICT DO NOTHING RETURNING business_day::text`);
    if(!rows[0])return 0;
    const processed=await run(tx);
    await tx.db.execute(sql`UPDATE priyopet_workspace.automation_runs SET processed=${processed},completed_at=now()
      WHERE task=${task} AND business_day=${rows[0].business_day}::date`);
    return processed;
  });
}

export async function recordAutomation(repository:CommerceRepository,task:string,run:()=>Promise<number>) {
  let processed:number;
  try {
    processed=await withBusinessActor({source:'automation'},run);
  } catch {
    await repository.transact(tx=>tx.db.execute(sql`INSERT INTO priyopet_workspace.automation_health(task,consecutive_failures)
      VALUES(${task},1) ON CONFLICT(task) DO UPDATE SET last_attempt_at=now(),
      consecutive_failures=priyopet_workspace.automation_health.consecutive_failures+1`));
    return {task,failed:true,processed:0};
  }
  await repository.transact(tx=>tx.db.execute(sql`INSERT INTO priyopet_workspace.automation_health(task,last_success_at,processed)
    VALUES(${task},now(),${processed}) ON CONFLICT(task) DO UPDATE SET last_attempt_at=now(),last_success_at=now(),consecutive_failures=0,
    processed=excluded.processed`));
  return {task,failed:false,processed};
}

export async function runScheduledWorkspaceWork(repository:CommerceRepository,
  {serverless=false}:{serverless?:boolean}={}) {
  const outcomes=[await recordAutomation(repository,'lease_reconciliation',()=>repository.transact(reconcileExpiredClaims))];
  if(process.env.PRIYOPET_SQL_REMINDER_POLICY_APPROVED==='1') {
    outcomes.push(await recordAutomation(repository,'preventive_reminders',()=>daily(repository,'preventive_reminders',tx=>{
      const config=reminderChoice.parse({channel:process.env.PRIYOPET_SQL_REMINDER_CHANNEL,template:process.env.PRIYOPET_SQL_REMINDER_TEMPLATE});
      return queuePreventiveReminders(tx,config);
    })));
  }
  if(process.env.PRIYOPET_SQL_INVENTORY_DIGEST_APPROVED==='1')
    outcomes.push(await recordAutomation(repository,'inventory_digest',()=>daily(repository,'inventory_digest',
      async tx=>(await queueInventoryDigests(tx)).queued)));
  if(process.env.PRIYOPET_SQL_SHARED_STOCK_APPROVED==='1')
    outcomes.push(await recordAutomation(repository,'shared_stock_projection',()=>refreshSharedStock(repository)));
  if(process.env.PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED==='1')
    outcomes.push(await recordAutomation(repository,'private_attachment_mirror',async()=>{
      const store=configuredPrivateObjects();
      return store?await synchronizePrivateObjects(repository,store,serverless?1:12):0;
    }));
  if(serverless&&process.env.PRIYOPET_PRIVATE_UPLOADS_APPROVED==='1')
    outcomes.push(await recordAutomation(repository,'private_upload_intent_cleanup',()=>
      repository.transact(async tx=>(await tx.db.execute(sql`
        DELETE FROM priyopet_workspace.private_upload_intents WHERE id IN (
          SELECT id FROM priyopet_workspace.private_upload_intents WHERE expires_at < now()-interval '1 day'
          ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING id`)).rows.length)));
  return outcomes;
}

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import type { CommerceRepository } from '../commerce/repository.js';
import { runScheduledWorkspaceWork } from './automation.js';

export function serverlessMaintenance(
  repository: CommerceRepository,
  secret: string,
  run = (repo: CommerceRepository) => runScheduledWorkspaceWork(repo, { serverless: true }),
  task = 'serverless_maintenance',
): RequestHandler {
  const expected = Buffer.from('Bearer ' + secret);
  return asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const provided = Buffer.from(req.get('Authorization') ?? '');
    if (req.method !== 'GET' || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      res.status(401).json({ success: false, message: 'Unauthorized', errorCode: 'UNAUTHORIZED' });
      return;
    }
    const claim = randomUUID();
    const acquired = await repository.transact(tx => tx.db.execute(sql`
      INSERT INTO priyopet_workspace.automation_leases(task,claim,expires_at)
      VALUES (${task},${claim},now()+interval '3 minutes')
      ON CONFLICT(task) DO UPDATE SET claim=excluded.claim,expires_at=excluded.expires_at
      WHERE priyopet_workspace.automation_leases.expires_at<=now() RETURNING task`));
    if (!acquired.rows.length) {
      res.status(202).json({ success: true, data: { status: 'running' } });
      return;
    }
    let ok:boolean;
    try {
      const outcomes = await run(repository);
      ok = outcomes.every(outcome => !outcome.failed);
    } finally {
      try {
        await repository.transact(tx => tx.db.execute(sql`DELETE FROM priyopet_workspace.automation_leases
          WHERE task=${task} AND claim=${claim}`));
      } catch {
        // The durable deadline releases an interrupted claim.
        console.error('Scheduled workspace lease needs expiry');
      }
    }
    res.status(ok ? 200 : 503).json({ success: ok, data: { status: ok ? 'complete' : 'review_required' } });
  });
}

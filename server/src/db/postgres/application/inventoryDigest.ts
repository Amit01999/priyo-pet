import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Forbidden } from '../../../errors/httpErrors.js';
import type { CommerceRepository, Scope } from '../commerce/repository.js';
import type { MessageTransport } from './business.js';
import { auditWorkspace, type WorkspaceHandler } from './workspaceSupport.js';
import { readDispatchPolicy,readOperatingPolicy } from './operatingPolicy.js';

const approved=()=>process.env.PRIYOPET_SQL_INVENTORY_DIGEST_APPROVED==='1';
const managers=['manager'] as const;

export function mountInventoryDigest(app:Express,api:string,handle:WorkspaceHandler) {
  app.get(api+'/inventory/digest',handle(managers,async({tx,actor})=>{
    const {rows}=await tx.db.execute<{subscribed:boolean}>(sql`SELECT subscribed
      FROM priyopet_workspace.inventory_digest_preferences WHERE manager_id=${actor}`);
    const history=await tx.db.execute(sql`SELECT id,business_day,status,finished_at FROM priyopet_workspace.inventory_digest_jobs
      WHERE manager_id=${actor} ORDER BY business_day DESC LIMIT 14`);
    return {enabled:approved(),subscribed:rows[0]?.subscribed??false,history:history.rows};
  }));
  app.patch(api+'/inventory/digest',handle(managers,async(ctx)=>{
    const data=z.object({subscribed:z.boolean()}).strict().parse(ctx.req.body);
    if(data.subscribed&&!approved()) throw Forbidden('Manager digest requires an approved communication policy');
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.inventory_digest_preferences(manager_id,subscribed)
      VALUES(${ctx.actor},${data.subscribed}) ON CONFLICT(manager_id) DO UPDATE SET subscribed=excluded.subscribed,updated_at=now()`);
    await auditWorkspace(ctx,'inventory_digest.subscription','inventory_digest',undefined,{after:data});
    return data;
  }));
}

export async function queueInventoryDigests(tx:Scope) {
  if(!approved()) throw Forbidden('Manager digest requires an approved communication policy');
  const expired=await tx.db.execute(sql`UPDATE priyopet_workspace.inventory_digest_jobs SET status='uncertain',finished_at=now(),claim_until=NULL
    WHERE status='working' AND claim_until<=now() RETURNING id`);
  const result=await tx.db.execute(sql`INSERT INTO priyopet_workspace.inventory_digest_jobs(manager_id,business_day,due_at)
    SELECT a.id,day.today,(day.today+time '09:00') AT TIME ZONE 'Asia/Dhaka'
    FROM priyopet_workspace.inventory_digest_preferences p JOIN priyopet_identity.accounts a ON a.id=p.manager_id
    CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date AS today) day
    WHERE p.subscribed AND a.active AND a.archived_at IS NULL AND a.staff_role='manager'
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.role_restrictions WHERE role='manager' AND area='inventory')
    ON CONFLICT(manager_id,business_day) DO NOTHING RETURNING id`);
  return {queued:result.rows.length,requiresReview:expired.rows.length};
}

export async function dispatchInventoryDigest(repository:CommerceRepository,transport:MessageTransport) {
  if(!approved()||process.env.PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED!=='1') throw Forbidden('Digest dispatch requires approved policy and SMTP');
  const claimed=await repository.transact(tx=>tx.db.execute<{id:string}>(sql`WITH head AS (
    SELECT id FROM priyopet_workspace.inventory_digest_jobs WHERE status='queued' AND due_at<=now()
    ORDER BY due_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE priyopet_workspace.inventory_digest_jobs j SET status='working',claim_until=now()+interval '2 minutes' FROM head
      WHERE j.id=head.id RETURNING j.id`));
  const job=claimed.rows[0];
  if(!job)return false;
  await repository.transact(async tx=>{
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,11)`);
    const locked=await tx.db.execute<{manager_id:string}>(sql`SELECT manager_id FROM priyopet_workspace.inventory_digest_jobs
      WHERE id=${job.id} AND status='working' AND claim_until>now() FOR UPDATE`);
    if(!locked.rows.length)return;
    const actor=locked.rows[0].manager_id;
    const target=await tx.db.execute<{email:string;locale:'en-BD'|'bn-BD'}>(sql`SELECT a.email,
      coalesce(locale.locale,'bn-BD') AS locale FROM priyopet_identity.accounts a
      JOIN priyopet_workspace.inventory_digest_preferences p ON p.manager_id=a.id
      LEFT JOIN priyopet_workspace.staff_preferences locale ON locale.account_id=a.id
      WHERE a.id=${actor} AND a.active AND a.archived_at IS NULL AND a.staff_role='manager' AND p.subscribed
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.role_restrictions WHERE role='manager' AND area='inventory')
      FOR SHARE OF a,p`);
    let status='blocked';
    if(target.rows[0]&&(await readDispatchPolicy(tx)).email){
      const person=target.rows[0];
      const days=(await readOperatingPolicy(tx)).value.expiryAlertDays;
      const records=await tx.db.execute<{sku:string;name:string;available:string;expired:string;soon:string;low:boolean}>(sql`WITH stock AS(
        SELECT m.id,m.sku,m.name,m.low_units,coalesce(sum(l.on_hand) FILTER(WHERE l.state='sellable' AND l.expires_on>day.today),0) AS available,
        coalesce(sum(l.on_hand) FILTER(WHERE l.expires_on<=day.today),0) AS expired,
        coalesce(sum(l.on_hand) FILTER(WHERE l.expires_on>day.today AND l.expires_on<=day.today+${days}::int),0) AS soon
        FROM priyopet_workspace.medicines m CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date AS today) day
        LEFT JOIN priyopet_workspace.stock_lots l ON l.medicine_id=m.id WHERE m.archived_at IS NULL GROUP BY m.id
      ) SELECT sku,name,available::text,expired::text,soon::text,available<low_units AS low
        FROM stock WHERE available<low_units OR expired>0 OR soon>0 ORDER BY name,sku LIMIT 101`);
      if(records.rows.length){
        const bn=person.locale==='bn-BD';
        const body=[bn?'মজুতের দৈনিক সতর্কতা':'Daily inventory alerts',
          bn?`SKU · পণ্য · বিক্রয়যোগ্য · মেয়াদোত্তীর্ণ · ${new Intl.NumberFormat('bn-BD').format(days)} দিনের মধ্যে মেয়াদ শেষ`:
            `SKU · Product · Sellable · Expired · Expires within ${days} days`,
          ...records.rows.slice(0,100).map(r=>[r.sku,r.name,r.available,r.expired,r.soon,r.low?(bn?'কম মজুত':'low stock'):''].join(' · ')),
          ...(records.rows.length>100?[bn?'সম্পূর্ণ তালিকা প্রতিবেদনে দেখুন।':'See the inventory report for the full list.']:[]),
        ].join('\n');
        try {
          await tx.db.execute(sql`SELECT set_config('idle_in_transaction_session_timeout','35s',true)`);
          const outcome=await transport.send({channel:'email',destination:person.email,template:'inventory-digest',
            body,locale:person.locale,idempotencyKey:job.id});
          status=outcome.status==='sent'?'submitted':outcome.status;
        } catch { status='uncertain'; }
      }
    }
    await tx.db.execute(sql`UPDATE priyopet_workspace.inventory_digest_jobs SET status=${status},finished_at=now(),claim_until=NULL WHERE id=${job.id}`);
  });
  return true;
}

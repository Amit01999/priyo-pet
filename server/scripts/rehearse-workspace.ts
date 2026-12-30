import { readFile, realpath, stat } from 'node:fs/promises';
import { relative, resolve, isAbsolute } from 'node:path';
import pg from 'pg';
import { z } from 'zod';
import { openPostgres } from '../src/db/postgres/client.js';
import { postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { importLegacyIdentity } from '../src/db/postgres/identity/legacy.js';
import { importCommerceFixture } from '../src/db/postgres/commerce/legacy.js';
import { importSalesFixture } from '../src/db/postgres/sales/legacy.js';
import { importCampaignFixture } from '../src/db/postgres/campaign/legacy.js';
import { importAssetFixture } from '../src/db/postgres/assets/legacy.js';
import { hashToken } from '../src/utils/tokens.js';
import { readVercelReleaseConfig } from '../src/db/postgres/application/neonConfig.js';

const record = z.record(z.string(),z.unknown());
const fixture = z.object({ dataset: z.literal('priyopet-synthetic-v1'),
  staff: z.array(record).default([]),
  commerce: z.object({ customers:z.array(record).optional(), categories:z.array(record).optional(), products:z.array(record).optional(),
    settings:z.array(record).optional(), carts:z.array(record).optional() }).strict(),
  sales:z.object({ orders:z.array(record),movements:z.array(record).optional(),productReceipts:z.array(record).optional() }).strict(),
  campaign:z.object({campaigns:z.array(record),blocks:z.array(record).optional(),appointments:z.array(record).optional(),
    guards:z.array(z.object({id:z.string(),campaignId:z.string().optional(),state:z.string()})).optional()}).strict(),
  assets:z.array(record).default([]),
}).strict();

const timestampNames = new Set(['createdAt','updatedAt','verifiedAt','registrationOpensAt','registrationClosesAt','archivedAt','at']);
function revive(key:string,value:unknown) {
  if(typeof value==='string' && timestampNames.has(key) && /T\d\d:\d\d/.test(value)) return new Date(value);
  return value;
}

function tally(states:Iterable<string>) {
  const totals:Record<string,number>={};
  for (const state of states) totals[state]=(totals[state]??0)+1;
  return totals;
}

async function reconcileLocalSnapshot() {
  const connection=await openPostgres('dev');
  const client=await connection.pool.connect().catch(async error=>{
    await connection.close();
    throw error;
  });
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const {rows}=await client.query(`
      WITH lot_journal AS (
        SELECT lot_id,sum(units) AS units FROM priyopet_workspace.stock_movements GROUP BY lot_id
      ), invoice_lines AS (
        SELECT invoice_id,sum(quantity::numeric*unit_minor) AS subtotal,sum(discount_minor) AS discount
        FROM priyopet_workspace.invoice_lines GROUP BY invoice_id
      ), measurements AS (
        SELECT 'staff_accounts' AS signal,count(*)::numeric AS value FROM priyopet_identity.accounts WHERE realm='staff'
        UNION ALL SELECT 'customer_accounts',count(*) FROM priyopet_identity.accounts WHERE realm='customer'
        UNION ALL SELECT 'archived_products',count(*) FROM priyopet_commerce.products WHERE archived_at IS NOT NULL
        UNION ALL SELECT 'active_products',count(*) FROM priyopet_commerce.products WHERE archived_at IS NULL
        UNION ALL SELECT 'sku_count',count(*) FROM priyopet_commerce.skus
        UNION ALL SELECT 'retired_skus',count(*) FROM priyopet_commerce.skus WHERE retired
        UNION ALL SELECT 'catalogue_units',coalesce(sum(on_hand),0) FROM priyopet_commerce.stock_balances
        UNION ALL SELECT 'negative_balances',count(*) FROM priyopet_commerce.stock_balances WHERE on_hand<0
        UNION ALL SELECT 'shop_order_count',count(*) FROM priyopet_sales.orders
        UNION ALL SELECT 'shop_cancelled_count',count(*) FROM priyopet_sales.orders WHERE status='Cancelled'
        UNION ALL SELECT 'shop_order_line_total_minor',coalesce(sum(total_minor),0) FROM priyopet_sales.order_lines
        UNION ALL SELECT 'native_shop_subtotal_mismatches',count(*) FROM priyopet_sales.orders o WHERE legacy_id IS NULL
          AND o.subtotal_minor<>coalesce((SELECT sum(l.total_minor) FROM priyopet_sales.order_lines l WHERE l.order_id=o.id),0)
        UNION ALL SELECT 'verified_shop_payment_minor',coalesce(sum(p.amount_minor),0) FROM priyopet_sales.shop_payment_claims p
          JOIN priyopet_sales.shop_payment_decisions d ON d.order_id=p.order_id WHERE d.outcome='Verified'
        UNION ALL SELECT 'rejected_shop_payments',count(*) FROM priyopet_sales.shop_payment_decisions WHERE outcome='Rejected'
        UNION ALL SELECT 'stock_journal_movements',count(*) FROM priyopet_sales.inventory_movements
        UNION ALL SELECT 'held_checkout',count(*) FROM priyopet_sales.checkout_attempts WHERE state='Held'
        UNION ALL SELECT 'pending_stock_restoration',count(*) FROM priyopet_sales.orders WHERE restoration='Pending'
        UNION ALL SELECT 'shop_reconciliation_records',count(*) FROM priyopet_sales.order_reconciliation
        UNION ALL SELECT 'campaign_appointments',count(*) FROM priyopet_campaign.appointments
        UNION ALL SELECT 'campaign_active_without_claim',count(*) FROM priyopet_campaign.appointments a WHERE a.active
          AND NOT EXISTS(SELECT 1 FROM priyopet_campaign.campaign_slot_claims c WHERE c.appointment_id=a.id)
        UNION ALL SELECT 'campaign_reconciliation_records',count(*) FROM priyopet_campaign.campaign_reconciliation
        UNION ALL SELECT 'asset_reconciliation_records',count(*) FROM priyopet_files.asset_reconciliation
        UNION ALL SELECT 'unreviewed_return_holds',count(*) FROM priyopet_workspace.shop_return_holds WHERE decision IS NULL
        UNION ALL SELECT 'pharmacy_lots',count(*) FROM priyopet_workspace.stock_lots
        UNION ALL SELECT 'pharmacy_on_hand_units',coalesce(sum(on_hand),0) FROM priyopet_workspace.stock_lots
        UNION ALL SELECT 'pharmacy_lots_without_journal',count(*) FROM priyopet_workspace.stock_lots l
          LEFT JOIN lot_journal j ON j.lot_id=l.id WHERE j.lot_id IS NULL
        UNION ALL SELECT 'pharmacy_lot_balance_mismatches',count(*) FROM priyopet_workspace.stock_lots l
          JOIN lot_journal j ON j.lot_id=l.id WHERE j.units<>l.on_hand
        UNION ALL SELECT 'issued_clinic_invoices',count(*) FROM priyopet_workspace.invoices WHERE status='issued'
        UNION ALL SELECT 'issued_clinic_line_total_mismatches',count(*) FROM priyopet_workspace.invoices i
          LEFT JOIN invoice_lines l ON l.invoice_id=i.id
          WHERE i.status='issued' AND (l.invoice_id IS NULL OR i.subtotal_minor<>l.subtotal OR i.discount_minor<>l.discount)
        UNION ALL SELECT 'private_assets_without_verified_copy',count(*) FROM priyopet_workspace.private_files f
          WHERE f.removed_at IS NULL AND NOT EXISTS(
            SELECT 1 FROM priyopet_workspace.private_object_copies c WHERE c.file_id=f.id)
        UNION ALL SELECT 'communication_jobs_needing_review',count(*) FROM priyopet_workspace.message_jobs WHERE status IN ('uncertain','failed')
      )
      SELECT signal,value::text FROM measurements ORDER BY signal`);
    await client.query('COMMIT');
    return rows;
  } finally {
    client.release(true);
    await connection.close();
  }
}

async function main() {
  const [command,input]=process.argv.slice(2);
  const staging = command==='import-staging';
  if(!staging&&(process.env.PRIYOPET_SQL_ISOLATED!=='1'||process.env.NODE_ENV==='production'))
    throw new Error('Select the local synthetic rehearsal profile');
  if(command==='reconcile'){
    console.info(JSON.stringify({target:'synthetic dev',signals:await reconcileLocalSnapshot()}));
    return;
  }
  if(!input||(command!=='inspect'&&command!=='import'&&!staging)) throw new Error('Specify inspect or import and a synthetic fixture');
  const root=await realpath(resolve('postgres.local','synthetic'));
  const file=await realpath(resolve(root,input));
  const child=relative(root,file);
  if(!child||child.startsWith('..')||isAbsolute(child)||!child.endsWith('.json')||(await stat(file)).size>32*1024*1024)
    throw new Error('Fixture must be a bounded JSON file inside the synthetic workspace path');
  const content=await readFile(file,'utf8');
  const data=fixture.parse(JSON.parse(content,revive));
  for(const account of [...data.staff,...data.commerce.customers??[]]){
    if(typeof account.email!=='string'||!account.email.endsWith('@example.test')) throw new Error('Fixture accounts must use example.test');
  }
  if(command==='inspect'){
    const counts=(x:Record<string,unknown>)=>Object.fromEntries(Object.entries(x).map(([name,items])=>[name,Array.isArray(items)?items.length:0]));
    console.info(JSON.stringify({ digest:hashToken(content),staff:data.staff.length,commerce:counts(data.commerce),sales:counts(data.sales),
      campaign:counts(data.campaign),assets:data.assets.length }));
    return;
  }
  const connection=staging?await openSyntheticStaging(hashToken(content)):await openPostgres('dev');
  try {
    const identities=createPostgresIdentityRepository(connection.pool);
    const repository=postgresCommerceRepository(connection.pool);
    const staff=[];
    for(const item of data.staff) staff.push((await importLegacyIdentity(identities,{...item,source:'admins'})).status);
    const commerce=await importCommerceFixture(repository,identities,data.commerce);
    const sales=await importSalesFixture(repository,data.sales);
    const campaign=await importCampaignFixture(repository,data.campaign);
    const assets=await importAssetFixture(repository,data.assets);
    console.info(JSON.stringify({ digest:hashToken(content),staff:tally(staff),commerce:tally(commerce.map(x=>x.status)),
      sales:tally(sales.results.map(x=>x.state)),campaign:tally(campaign.map(x=>x.state)),assets:tally(assets.results.map(x=>x.status)) }));
  } finally { await connection.close(); }
}

async function openSyntheticStaging(digest: string) {
  const config=readVercelReleaseConfig(process.env);
  if(config.profile!=='staging'||process.env.PRIYOPET_STAGING_FIXTURE_APPROVED_SHA256!==digest)
    throw new Error('Explicit staging fixture approval is required');
  const pool=new pg.Pool(config.database);
  try {
    const {rows}=await pool.query<{ok:boolean}>(`SELECT current_database()=$1 AND current_user=$2
      AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'priyopet_%' AND pg_has_role(n.nspowner,'MEMBER'))
      AND (SELECT count(*)=1 AND bool_and(profile='staging') FROM priyopet_environment.release_identity)
      AND NOT EXISTS(SELECT 1 FROM priyopet_identity.accounts WHERE lower(email) NOT LIKE '%@example.test')
      AND EXISTS(SELECT 1 FROM priyopet_workspace.schema_versions WHERE name='0035_private_upload_intents.sql') AS ok
      FROM pg_roles r WHERE r.rolname=current_user`,[config.database.database,config.database.user]);
    if(!rows[0]?.ok)throw new Error('Approved synthetic staging profile did not match');
    return {pool,close:()=>pool.end()};
  }catch(error){
    await pool.end();
    throw error;
  }
}
void main().catch(()=>{console.error('Synthetic rehearsal failed. Check its local environment and fixture format.');process.exitCode=1;});

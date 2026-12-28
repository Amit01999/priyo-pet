import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { mongo } from 'mongoose';
import { openPostgres } from '../src/db/postgres/client.js';
import { migrateIdentity } from '../src/db/postgres/identity/migrate.js';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { importLegacyIdentity } from '../src/db/postgres/identity/legacy.js';
import { migrateCommerce } from '../src/db/postgres/commerce/migrate.js';
import { poisha, postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { importCommerceFixture } from '../src/db/postgres/commerce/legacy.js';
import { migrateSales } from '../src/db/postgres/sales/migrate.js';
import { importSalesFixture } from '../src/db/postgres/sales/legacy.js';
import { migrateCampaign } from '../src/db/postgres/campaign/migrate.js';
import { importCampaignFixture } from '../src/db/postgres/campaign/legacy.js';
import { importAssetFixture } from '../src/db/postgres/assets/legacy.js';
import { migrateWorkspace } from '../src/db/postgres/workspaceMigrations.js';

const dataset = 'priyopet_atlas_rehearsal';
const sourceNames = [
  'admins', 'customers', 'categories', 'products', 'carts', 'shopsettings', 'orders', 'stockmovements',
  'campaigns', 'slotblocks', 'appointments', 'operationguards', 'productimageassets', 'refreshtokens', 'customerrefreshtokens',
] as const;
type SourceName = typeof sourceNames[number];

function convert(value: unknown): unknown {
  if (value instanceof mongo.ObjectId) return value.toHexString();
  if (value instanceof mongo.Decimal128) return value.toString();
  if (Array.isArray(value)) return value.map(convert);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, convert(field)]));
  }
  return value;
}

function tally(states: string[]) {
  const summary: Record<string, number> = {};
  for (const state of states) summary[state] = (summary[state] ?? 0) + 1;
  return summary;
}

function money(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  try { return poisha(value); } catch { return null; }
}

async function main() {
  const [restore, mongoPortValue] = process.argv.slice(2);
  const mongoPort = Number(mongoPortValue);
  if (!/^restored-[a-zA-Z0-9]{6}$/.test(restore ?? '') || !Number.isInteger(mongoPort) || mongoPort < 55670 || mongoPort > 55689 ||
      !/^[a-f\d]{64}$/.test(process.env.PRIYOPET_ATLAS_REHEARSAL_APPROVED ?? '')) throw new Error('Select a verified archive rehearsal');
  const guardedRoot = await realpath(resolve('postgres.local', 'atlas-round93'));
  const restored = await realpath(join(guardedRoot, restore));
  if (dirname(restored) !== guardedRoot) throw new Error('Unexpected restored path');
  const backup = JSON.parse(await readFile(join(restored,'restore-verified.json'),'utf8'));
  if (!/^atlas-[a-zA-Z0-9]{6}$/.test(backup.snapshot ?? '') || !Array.isArray(backup.differences) || backup.differences.length)
    throw new Error('Restore does not reference a verified backup');
  const manifest = JSON.parse(await readFile(join(guardedRoot,backup.snapshot,'manifest.json'),'utf8'));
  if (manifest.sha256 !== process.env.PRIYOPET_ATLAS_REHEARSAL_APPROVED) throw new Error('Rehearsal digest does not match the source archive');
  const url = new URL(process.env.POSTGRES_TEST_DATABASE_URL ?? '');
  if (Number(url.port) < 55437 || Number(url.port) > 55459) throw new Error('Use an independent local SQL rehearsal port');

  const source = new mongo.MongoClient(`mongodb://127.0.0.1:${mongoPort}`, {
    directConnection:true,retryWrites:false,serverSelectionTimeoutMS:5000,
  });
  const target = await openPostgres('test');
  try {
    const proof = await target.pool.query<{ digest:string }>('SELECT digest FROM priyopet_environment.atlas_rehearsal');
    if (proof.rowCount !== 1 || proof.rows[0].digest !== manifest.sha256) throw new Error('SQL rehearsal target does not match the archive');
    await source.connect();
    const options = await source.db('admin').command({ getCmdLineOpts: 1 });
    if (resolve(options.parsed?.storage?.dbPath ?? '') !== join(restored,'data') || options.parsed?.net?.bindIp !== '127.0.0.1')
      throw new Error('Unexpected source daemon for the restored archive');
    const mongoDb = source.db(dataset);
    const present = new Set((await mongoDb.listCollections({}, {nameOnly:true}).toArray()).map(row=>row.name));
    const data = Object.fromEntries(await Promise.all(sourceNames.map(async name=>{
      const found = present.has(name) ? await mongoDb.collection(name).find({}).sort({_id:1}).toArray() : [];
      return [name, found.map(row=>convert(row))];
    }))) as Record<SourceName,Record<string,unknown>[]>;
    for (const name of sourceNames) if (present.has(name) && data[name].length !== backup.restored?.[name]?.documents)
      throw new Error('Restored source inventory changed');

    await migrate(target.db,{ migrationsFolder:resolve('drizzle') });
    await migrateIdentity(target.pool);
    await migrateCommerce(target.pool);
    await migrateSales(target.pool);
    await migrateCampaign(target.pool);
    await migrateWorkspace(target.pool);
    const identities = createPostgresIdentityRepository(target.pool);
    const repository = postgresCommerceRepository(target.pool);
    async function apply() {
      const admins = [];
      for (const admin of data.admins) admins.push(await importLegacyIdentity(identities,{...admin,source:'admins'}));
      const commerce = await importCommerceFixture(repository,identities,{ customers:data.customers,categories:data.categories,
        products:data.products,carts:data.carts,settings:data.shopsettings,productImageAssets:data.productimageassets });
      const sales = await importSalesFixture(repository,{ orders:data.orders,movements:data.stockmovements,
        productReceipts:data.products.map(product=>({ ...product,productId:product._id })) });
      const campaign = await importCampaignFixture(repository,{campaigns:data.campaigns,blocks:data.slotblocks,appointments:data.appointments,
        guards:data.operationguards.map(guard=>({ id:String(guard._id),
          campaignId:typeof guard.campaignId==='string'?guard.campaignId:undefined,
          state:typeof guard.state==='string'?guard.state:'legacy_state_unclassified' })) });
      const assets = await importAssetFixture(repository,data.productimageassets);
      return { summary:{ admins:tally(admins.map(row=>row.status)),commerce:tally(commerce.map(row=>row.status)),sales:tally(sales.results.map(row=>row.state)),
        campaign:tally(campaign.map(row=>row.state)),assets:tally(assets.results.map(row=>row.status)), salesProtectedHolds:sales.orphans.length,
        invalidMovements:sales.invalidMovements.length,invalidReceipts:sales.invalidReceipts.length,
        issues:tally([...admins.flatMap(row=>row.status==='review'?[row.reason]:[]),...commerce.flatMap(row=>row.notes),
          ...sales.results.flatMap(row=>row.notes),...campaign.flatMap(row=>row.reason?[row.reason]:[])]) },
        sourceTotals:sales.sourceTotals,
        review:{ commerce:commerce.filter(row=>row.status==='review'),sales:sales.results.filter(row=>row.state==='review'||row.state==='held'||row.notes.length),
          campaign:campaign.filter(row=>row.state==='review'),assets:assets.results.filter(row=>row.status==='review') } };
    }
    const summarize = async () => (await target.pool.query(`SELECT
      (SELECT count(*)::int FROM priyopet_identity.accounts) AS accounts,
      (SELECT count(*)::int FROM priyopet_commerce.products) AS products,
      (SELECT count(*)::int FROM priyopet_commerce.skus) AS skus,
      (SELECT COALESCE(sum(on_hand),0)::text FROM priyopet_commerce.stock_balances) AS quantity,
      (SELECT count(*)::int FROM priyopet_sales.orders) AS orders,
      (SELECT count(*)::int FROM priyopet_campaign.campaign_slot_claims) AS slots,
      (SELECT count(*)::int FROM priyopet_campaign.appointments) AS appointments,
      (SELECT count(*)::int FROM priyopet_sales.inventory_movements) AS movements,
      (SELECT count(*)::int FROM priyopet_sales.order_reconciliation) AS order_holds,
      (SELECT count(*)::int FROM priyopet_campaign.campaign_reconciliation) AS campaign_holds,
      (SELECT count(*)::int FROM priyopet_identity.sessions) AS sessions,
      (SELECT count(*)::int FROM priyopet_workspace.message_jobs) AS message_jobs`)).rows[0];
    const first = await apply();
    const beforeReplay = await summarize();
    const replay = await apply();
    const afterReplay = await summarize();
    const replayStable = JSON.stringify(beforeReplay) === JSON.stringify(afterReplay) &&
      [replay.summary.admins,replay.summary.commerce,replay.summary.sales,replay.summary.campaign,replay.summary.assets].every(counts=>!counts.imported);
    const {rows: convertedOrders} = await target.pool.query<{
      legacy_id:string; owner:string; subtotal:string; delivery:string; total:string; status:string; amount:string|null; payment_status:string;
    }>(`
      SELECT o.legacy_id,a.public_id AS owner,o.subtotal_minor::text AS subtotal,o.delivery_minor::text AS delivery,
        o.total_minor::text AS total,o.status,c.amount_minor::text AS amount,c.status AS payment_status
      FROM priyopet_sales.orders o JOIN priyopet_identity.accounts a ON a.id=o.owner_id
      JOIN priyopet_sales.shop_payment_claims c ON c.order_id=o.id`);
    const orders = new Map(data.orders.map(row=>[row._id,row]));
    const financialDifferences = convertedOrders.filter(row=>{
      const original = orders.get(row.legacy_id);
      return !original || original.customerId!==row.owner || money(original.subtotal)!==BigInt(row.subtotal) ||
        money(original.deliveryCharge)!==BigInt(row.delivery) || money(original.total)!==BigInt(row.total) || original.orderStatus!==row.status ||
        money(original.paymentAmount)!==(row.amount===null?null:BigInt(row.amount)) || original.paymentStatus!==row.payment_status;
    }).length;
    const {rows: targetLines} = await target.pool.query<{
      order:string; position:number; product:string; variant:string|null; quantity:string; regular:string; selling:string; total:string;
    }>(`SELECT o.legacy_id AS "order",l.position,l.product_public_id AS product,l.variant_public_id AS variant,
      l.quantity::text,l.regular_minor::text AS regular,l.selling_minor::text AS selling,l.total_minor::text AS total
      FROM priyopet_sales.order_lines l JOIN priyopet_sales.orders o ON o.id=l.order_id`);
    const orderLineDifferences=targetLines.filter(row=>{
      const order=orders.get(row.order);
      const line=Array.isArray(order?.items)?order.items[row.position]:undefined;
      return !line || line.productId!==row.product || (line.variantId??null)!==row.variant || String(line.quantity)!==row.quantity ||
        money(line.unitPriceRegular)!==BigInt(row.regular) || money(line.unitPriceDiscounted)!==BigInt(row.selling) || money(line.lineTotal)!==BigInt(row.total);
    }).length;
    const {rows:[targetTotals]} = await target.pool.query(`SELECT count(*)::int AS orders,
      (SELECT count(*)::int FROM priyopet_sales.order_lines) AS items,
      coalesce(sum(o.subtotal_minor),0)::text AS subtotal,coalesce(sum(o.delivery_minor),0)::text AS delivery,
      coalesce(sum(o.total_minor),0)::text AS total,
      coalesce(sum(coalesce(c.amount_minor,o.total_minor)) FILTER (WHERE c.status='Verified'),0)::text AS "grossVerified",
      count(*) FILTER (WHERE c.status='Rejected')::int AS rejected,
      count(*) FILTER (WHERE c.status='Verified' AND o.status='Cancelled')::int AS "paidCancelled"
      FROM priyopet_sales.orders o JOIN priyopet_sales.shop_payment_claims c ON c.order_id=o.id`);
    const salesAggregateDifferences = Object.entries(first.sourceTotals).filter(([key,value])=>String(value)!==String(targetTotals[key])).length;
    const {rows:[balanceCheck]} = await target.pool.query<{ differences:number }>(`SELECT count(*)::int AS differences FROM (
      SELECT b.sku_id FROM priyopet_commerce.stock_balances b LEFT JOIN priyopet_sales.inventory_movements m ON m.sku_id=b.sku_id
      GROUP BY b.sku_id,b.on_hand HAVING sum(m.delta) FILTER (WHERE m.after_qty IS NOT NULL) IS DISTINCT FROM b.on_hand
    ) gaps`);
    const stockKey = (product:unknown,variant:unknown) => JSON.stringify([product,variant??null]);
    const sourceBalances=new Map<string,unknown>();
    for (const product of data.products) {
      if (product.hasVariants!==true || product.stock || product.priceRegular!=null || product.priceDiscounted!=null)
        sourceBalances.set(stockKey(product._id,null),product.stock??0);
      if (Array.isArray(product.variants)) for (const variant of product.variants)
        sourceBalances.set(stockKey(product._id,variant._id),variant.stock??0);
    }
    const {rows: targetBalances} = await target.pool.query<{product:string;variant:string|null;quantity:string}>(`
      SELECT p.legacy_id AS product,s.variant_id AS variant,b.on_hand::text AS quantity FROM priyopet_commerce.stock_balances b
      JOIN priyopet_commerce.skus s ON s.id=b.sku_id JOIN priyopet_commerce.products p ON p.id=s.product_id`);
    const stockSourceDifferences=Math.abs(sourceBalances.size-targetBalances.length) + targetBalances.filter(row=>
      String(sourceBalances.get(stockKey(row.product,row.variant)))!==row.quantity).length;
    const {rows: campaignRows} = await target.pool.query<{
      legacy_id:string; campaign:string; day:string; slot:number; active:boolean; status:string; payment:string|null; amount:string|null;
    }>(`SELECT a.legacy_id,c.public_id AS campaign,d.local_date::text AS day,a.slot_number AS slot,a.active,a.status,p.status AS payment,p.amount_minor::text AS amount
      FROM priyopet_campaign.appointments a JOIN priyopet_campaign.campaigns c ON c.id=a.campaign_id
      JOIN priyopet_campaign.campaign_days d ON d.id=a.day_id
      JOIN priyopet_campaign.campaign_payment_claims p ON p.appointment_id=a.id`);
    const appointments = new Map(data.appointments.map(row=>[row._id,row]));
    const campaignDifferences = Math.abs(appointments.size-campaignRows.length) + campaignRows.filter(row=>{
      const original=appointments.get(row.legacy_id);
      return !original || original.campaignId!==row.campaign || original.appointmentDate!==row.day || original.slotNumber!==row.slot ||
        original.bookingStatus!==row.status || (original.isActive??(original.bookingStatus!=='Cancelled'))!==row.active ||
        (original.paymentStatus??null)!==row.payment || money(original.paymentAmount)!==(row.amount===null?null:BigInt(row.amount));
    }).length;
    const accounts = [...data.admins,...data.customers];
    const savedCredentials = await target.pool.query<{ legacy_id:string; password_hash:string }>(`SELECT a.legacy_id,c.hash AS password_hash
      FROM priyopet_identity.accounts a JOIN priyopet_identity.password_credentials c ON c.account_id=a.id`);
    const hashes = new Map(accounts.map(row=>[row._id,row.passwordHash]));
    const passwordHashDifferences = savedCredentials.rows.filter(row=>hashes.get(row.legacy_id)!==row.password_hash).length;
    const ignoredSessions = data.refreshtokens.length + data.customerrefreshtokens.length;
    const unclassifiedCollections = [...present].filter(name=>!(sourceNames as readonly string[]).includes(name)).length;
    const report={ first:first.summary,replay:replay.summary,converted:afterReplay,replayStable,financialDifferences,salesAggregateDifferences,
      orderLineDifferences,campaignDifferences,stockSourceDifferences,stockJournalDifferences:balanceCheck.differences,passwordHashDifferences,
      sourceOrders:data.orders.length,convertedOrders:convertedOrders.length,sourceAccounts:accounts.length,preservedHashes:savedCredentials.rowCount,
      sourceCollections:present.size,archivedRefreshSessions:ignoredSessions,sourceGuardsHeld:data.operationguards.length,unclassifiedCollections };
    await writeFile(join(restored,'migration-reconciliation.json'),JSON.stringify({ ...report,review:first.review },null,2),{flag:'wx',mode:0o600});
    console.info(JSON.stringify(report));
    const {admins,commerce,sales,campaign,assets,salesProtectedHolds,invalidMovements,invalidReceipts}=first.summary;
    if (!replayStable || financialDifferences || salesAggregateDifferences || orderLineDifferences || campaignDifferences || stockSourceDifferences || balanceCheck.differences ||
        passwordHashDifferences || savedCredentials.rowCount!==accounts.length || unclassifiedCollections || afterReplay.sessions || afterReplay.message_jobs ||
        afterReplay.order_holds || afterReplay.campaign_holds || salesProtectedHolds || invalidMovements || invalidReceipts ||
        [admins,commerce,sales,campaign,assets].some(counts=>counts.review||counts.held)) process.exitCode=2;
  } finally { await Promise.all([source.close(),target.close()]); }
}

void main().catch(error=>{
  const code=error?.cause?.code??error?.code;
  console.error(JSON.stringify({ message:'Isolated Atlas migration rehearsal stopped',code:typeof code==='string'&&/^[A-Z0-9_]+$/.test(code)?code:undefined }));
  process.exitCode=1;
});

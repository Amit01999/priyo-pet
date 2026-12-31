import type { Pool } from 'pg';
import { mongo } from 'mongoose';
import { createPostgresIdentityRepository } from '../src/db/postgres/identity/repository.js';
import { importLegacyIdentity } from '../src/db/postgres/identity/legacy.js';
import { poisha, postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { importCommerceFixture } from '../src/db/postgres/commerce/legacy.js';
import { importSalesFixture } from '../src/db/postgres/sales/legacy.js';
import { importCampaignFixture } from '../src/db/postgres/campaign/legacy.js';
import { importAssetFixture } from '../src/db/postgres/assets/legacy.js';
import { applyAtlasB2Map } from './atlas-b2-apply.js';
import type { AtlasB2Map } from './atlas-b2-images.js';

export const sourceNames = [
  'admins', 'customers', 'categories', 'products', 'carts', 'shopsettings', 'orders', 'stockmovements',
  'campaigns', 'slotblocks', 'appointments', 'operationguards', 'productimageassets', 'refreshtokens', 'customerrefreshtokens',
] as const;
export type SourceName = typeof sourceNames[number];

export function convertAtlasValue(value: unknown): unknown {
  if (value instanceof mongo.ObjectId) return value.toHexString();
  if (value instanceof mongo.Decimal128) return value.toString();
  if (Array.isArray(value)) return value.map(convertAtlasValue);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, convertAtlasValue(field)]));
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

export type AtlasData = Record<SourceName,Record<string,unknown>[]>;

export async function readAtlasData(db: mongo.Db, expected: Record<string,{documents:number}>) {
  const collections = await db.listCollections({}, {nameOnly:false}).toArray();
  const present = new Set(collections.filter(item=>item.type==='collection').map(item=>item.name));
  if (Object.keys(expected).length!==present.size || Object.keys(expected).some(name=>!present.has(name)))
    throw new Error('Restored source collection inventory changed');
  const data = Object.fromEntries(await Promise.all(sourceNames.map(async name=>{
    const found = present.has(name) ? await db.collection(name).find({}).sort({_id:1}).toArray() : [];
    if (found.length!==(expected[name]?.documents??0)) throw new Error('Restored source document inventory changed');
    return [name,found.map(convertAtlasValue)];
  }))) as AtlasData;
  return {data,present};
}

export function inspectAtlasExceptions(data: AtlasData) {
  const customers = new Set(data.customers.map(row=>row._id));
  const registry = new Map<unknown,Set<unknown>>();
  for(const row of data.productimageassets){
    const urls=registry.get(row._id)??new Set();
    urls.add(row.url);
    registry.set(row._id,urls);
  }
  const orphanCarts = data.carts.filter(row=>!customers.has(row.customerId)).map(row=>({
    sourceId:row._id, missingCustomerId:row.customerId, lines:Array.isArray(row.items)?row.items.length:0,
  }));
  const images = data.products.flatMap(row=>Array.isArray(row.images)?row.images.flatMap((url,position)=>{
    const pairs=Array.isArray(row.imageAssets)?row.imageAssets.filter(pair=>pair.url===url&&typeof pair.publicId==='string'):[];
    const ids=new Set(pairs.map(pair=>pair.publicId));
    const registered=registry.get([...ids][0]);
    const proved=ids.size===1&&registered?.size===1&&registered.has(url);
    return proved?[]:[{sourceProduct:row._id,position,code:ids.size>1?'ambiguous_registration':ids.size?'registration_unproven':'missing_paired_registration'}];
  }):[]);
  return { orphanCarts, images, counts:{ orphanCarts:orphanCarts.length, distinctMissingCustomers:new Set(orphanCarts.map(row=>row.missingCustomerId)).size,
    unconfirmedImages:images.length, sourceMovements:data.stockmovements.length } };
}

export async function convertAtlas(pool: Pool, data: AtlasData, present: ReadonlySet<string>,media?:AtlasB2Map) {
  const identities = createPostgresIdentityRepository(pool);
  const repository = postgresCommerceRepository(pool);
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
  const summarize = async () => (await pool.query(`SELECT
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
  const imageMigration=media?await applyAtlasB2Map(repository,data,media):undefined;
  const beforeReplay = await summarize();
  const replay = await apply();
  if(media&&(await applyAtlasB2Map(repository,data,media)).replaced!==0)throw new Error('Media conversion did not replay safely');
  const afterReplay = await summarize();
  const replayStable = JSON.stringify(beforeReplay) === JSON.stringify(afterReplay) &&
    [replay.summary.admins,replay.summary.commerce,replay.summary.sales,replay.summary.campaign,replay.summary.assets].every(counts=>!counts.imported);
  const {rows: convertedOrders} = await pool.query<{
    legacy_id:string; owner:string; subtotal:string; delivery:string; total:string; status:string; amount:string|null; payment_status:string; reference:string;
  }>(`
    SELECT o.legacy_id,a.public_id AS owner,o.subtotal_minor::text AS subtotal,o.delivery_minor::text AS delivery,
      o.total_minor::text AS total,o.status,c.amount_minor::text AS amount,c.status AS payment_status,c.reference
    FROM priyopet_sales.orders o JOIN priyopet_identity.accounts a ON a.id=o.owner_id
    JOIN priyopet_sales.shop_payment_claims c ON c.order_id=o.id`);
  const orders = new Map(data.orders.map(row=>[row._id,row]));
  const financialDifferences = convertedOrders.filter(row=>{
    const original = orders.get(row.legacy_id);
    return !original || original.customerId!==row.owner || money(original.subtotal)!==BigInt(row.subtotal) ||
      money(original.deliveryCharge)!==BigInt(row.delivery) || money(original.total)!==BigInt(row.total) || original.orderStatus!==row.status ||
      money(original.paymentAmount)!==(row.amount===null?null:BigInt(row.amount)) || original.paymentStatus!==row.payment_status ||
      String(original.paymentReference??'').trim()!==row.reference;
  }).length;
  const {rows: targetLines} = await pool.query<{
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
  const {rows:[targetTotals]} = await pool.query(`SELECT count(*)::int AS orders,
    (SELECT count(*)::int FROM priyopet_sales.order_lines) AS items,
    coalesce(sum(o.subtotal_minor),0)::text AS subtotal,coalesce(sum(o.delivery_minor),0)::text AS delivery,
    coalesce(sum(o.total_minor),0)::text AS total,
    coalesce(sum(coalesce(c.amount_minor,o.total_minor)) FILTER (WHERE c.status='Verified'),0)::text AS "grossVerified",
    count(*) FILTER (WHERE c.status='Rejected')::int AS rejected,
    count(*) FILTER (WHERE c.status='Verified' AND o.status='Cancelled')::int AS "paidCancelled"
    FROM priyopet_sales.orders o JOIN priyopet_sales.shop_payment_claims c ON c.order_id=o.id`);
  const salesAggregateDifferences = Object.entries(first.sourceTotals).filter(([key,value])=>String(value)!==String(targetTotals[key])).length;
  const {rows:[balanceCheck]} = await pool.query<{ differences:number }>(`SELECT count(*)::int AS differences FROM (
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
  const {rows: targetBalances} = await pool.query<{product:string;variant:string|null;quantity:string}>(`
    SELECT p.legacy_id AS product,s.variant_id AS variant,b.on_hand::text AS quantity FROM priyopet_commerce.stock_balances b
    JOIN priyopet_commerce.skus s ON s.id=b.sku_id JOIN priyopet_commerce.products p ON p.id=s.product_id`);
  const stockSourceDifferences=Math.abs(sourceBalances.size-targetBalances.length) + targetBalances.filter(row=>
    String(sourceBalances.get(stockKey(row.product,row.variant)))!==row.quantity).length;
  const {rows: campaignRows} = await pool.query<{
    legacy_id:string; campaign:string; day:string; slot:number; active:boolean; status:string; payment:string|null; amount:string|null; reference:string|null;
  }>(`SELECT a.legacy_id,c.public_id AS campaign,d.local_date::text AS day,a.slot_number AS slot,a.active,a.status,p.status AS payment,p.amount_minor::text AS amount,p.reference
    FROM priyopet_campaign.appointments a JOIN priyopet_campaign.campaigns c ON c.id=a.campaign_id
    JOIN priyopet_campaign.campaign_days d ON d.id=a.day_id
    JOIN priyopet_campaign.campaign_payment_claims p ON p.appointment_id=a.id`);
  const appointments = new Map(data.appointments.map(row=>[row._id,row]));
  const campaignDifferences = Math.abs(appointments.size-campaignRows.length) + campaignRows.filter(row=>{
    const original=appointments.get(row.legacy_id);
    return !original || original.campaignId!==row.campaign || original.appointmentDate!==row.day || original.slotNumber!==row.slot ||
      original.bookingStatus!==row.status || (original.isActive??(original.bookingStatus!=='Cancelled'))!==row.active ||
      (original.paymentStatus??null)!==row.payment || money(original.paymentAmount)!==(row.amount===null?null:BigInt(row.amount)) ||
      (typeof original.paymentReference==='string'?original.paymentReference.trim():null)!==row.reference;
  }).length;
  const accounts = [...data.admins,...data.customers];
  const savedCredentials = await pool.query<{ legacy_id:string; password_hash:string }>(`SELECT a.legacy_id,c.hash AS password_hash
    FROM priyopet_identity.accounts a JOIN priyopet_identity.password_credentials c ON c.account_id=a.id`);
  const hashes = new Map(accounts.map(row=>[row._id,row.passwordHash]));
  const passwordHashDifferences = savedCredentials.rows.filter(row=>hashes.get(row.legacy_id)!==row.password_hash).length;
  const ignoredSessions = data.refreshtokens.length + data.customerrefreshtokens.length;
  const unclassifiedCollections = [...present].filter(name=>!(sourceNames as readonly string[]).includes(name)).length;
  const campaignVerified=(rows:{status:unknown;amount:bigint|null}[])=>({
    records:rows.filter(row=>row.status==='Verified').length,
    amountMinor:String(rows.reduce((sum,row)=>sum+(row.status==='Verified'?row.amount??0n:0n),0n)),
  });
  const financialTotals={currency:'BDT',unit:'poisha',
    sourceShop:Object.fromEntries(Object.entries(first.sourceTotals).map(([key,value])=>[key,typeof value==='bigint'?String(value):value])),
    targetShop:targetTotals,
    sourceCampaignVerified:campaignVerified(data.appointments.map(row=>({status:row.paymentStatus,amount:money(row.paymentAmount)}))),
    targetCampaignVerified:campaignVerified(campaignRows.map(row=>({status:row.payment,amount:row.amount===null?null:BigInt(row.amount)}))),
  };
  const report={ first:first.summary,replay:replay.summary,converted:afterReplay,replayStable,financialDifferences,salesAggregateDifferences,
    orderLineDifferences,campaignDifferences,stockSourceDifferences,stockJournalDifferences:balanceCheck.differences,passwordHashDifferences,
    sourceOrders:data.orders.length,convertedOrders:convertedOrders.length,sourceAccounts:accounts.length,preservedHashes:savedCredentials.rowCount,
    sourceCollections:present.size,archivedRefreshSessions:ignoredSessions,sourceGuardsHeld:data.operationguards.length,unclassifiedCollections,financialTotals };
  const {admins,commerce,sales,campaign,assets,salesProtectedHolds,invalidMovements,invalidReceipts}=first.summary;
  const blocked = !replayStable || financialDifferences || salesAggregateDifferences || orderLineDifferences || campaignDifferences || stockSourceDifferences || balanceCheck.differences ||
      passwordHashDifferences || savedCredentials.rowCount!==accounts.length || unclassifiedCollections || afterReplay.sessions || afterReplay.message_jobs ||
      afterReplay.order_holds || afterReplay.campaign_holds || salesProtectedHolds || invalidMovements || invalidReceipts ||
      [admins,commerce,sales,campaign,assets].some(counts=>counts.review||counts.held);
  const exceptionEvidence=inspectAtlasExceptions(data);
  const {rows:retainedHolds}=await pool.query<{id:string}>(`SELECT o.legacy_id AS id
    FROM priyopet_sales.order_reconciliation r JOIN priyopet_sales.orders o ON o.id=r.order_id
    WHERE r.code='historical_order_evidence' AND r.evidence->'notes' ? 'unresolved_original_inventory'`);
  const salesReview=[...first.review.sales];
  const reportedHolds=new Set(salesReview.filter(row=>row.notes.includes('unresolved_original_inventory')).map(row=>row.id));
  for(const {id} of retainedHolds)if(!reportedHolds.has(id))
    salesReview.push({id,state:'existing',notes:['unresolved_original_inventory']});
  return { report:{...report,exceptionCounts:exceptionEvidence.counts}, blocked,
    review:{...first.review,sales:salesReview,orphanCarts:exceptionEvidence.orphanCarts,unconfirmedImages:exceptionEvidence.images,imageMigration} };
}

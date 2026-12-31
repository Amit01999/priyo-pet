import type { Pool } from 'pg';
import type { AtlasData, convertAtlas } from './atlas-conversion.js';

type Conversion=Awaited<ReturnType<typeof convertAtlas>>;
const key=(...parts:unknown[])=>JSON.stringify(parts);

function differences(expected:Map<string,unknown>,actual:Map<string,unknown>) {
  let count=0;
  for(const [id,value] of expected)if(!actual.has(id)||!Object.is(value,actual.get(id)))count++;
  for(const id of actual.keys())if(!expected.has(id))count++;
  return count;
}

export async function checkSnapshotReconciliation(pool:Pool,data:AtlasData,result:Conversion) {
  const [{rows:gallery},{rows:saleImages},{rows:registry},{rows:[counts]}]=await Promise.all([
    pool.query<{product:string;position:number;url:string}>(`SELECT p.legacy_id AS product,i.position,i.url FROM priyopet_commerce.product_images i
      JOIN priyopet_commerce.products p ON p.id=i.product_id WHERE i.detached_at IS NULL`),
    pool.query<{sale:string;position:number;url:string}>(`SELECT o.legacy_id AS sale,l.position,l.image AS url FROM priyopet_sales.order_lines l
      JOIN priyopet_sales.orders o ON o.id=l.order_id WHERE l.image IS NOT NULL`),
    pool.query<{provider:string;asset:string;url:string}>(`SELECT a.provider,a.provider_key AS asset,u.url
      FROM priyopet_files.assets a JOIN priyopet_files.asset_delivery_urls u ON u.asset_id=a.id`),
    pool.query<{campaigns:number;categories:number}>(`SELECT (SELECT count(*)::int FROM priyopet_campaign.campaigns) AS campaigns,
      (SELECT count(*)::int FROM priyopet_commerce.categories) AS categories`),
  ]);
  const expectedGallery=new Map<string,unknown>();
  for(const product of data.products)if(Array.isArray(product.images))
    product.images.forEach((url,position)=>expectedGallery.set(key(product._id,position),url));
  const expectedSales=new Map<string,unknown>();
  for(const order of data.orders){
    if(['Validating','Reserving','Aborting','Aborted'].includes(String(order.checkoutState)))continue;
    if(Array.isArray(order.items))order.items.forEach((item,position)=>{
      if(typeof item?.image==='string')expectedSales.set(key(order._id,position),item.image);
    });
  }
  const expectedRegistry=new Map<string,unknown>();
  for(const asset of data.productimageassets){
    const aliases=Array.isArray(asset.aliases)?asset.aliases:[];
    for(const url of [asset.url,...aliases])expectedRegistry.set(key(asset.provider??'cloudinary',asset._id,url),true);
  }
  const media={productReferences:gallery.length,orderReferences:saleImages.length,registeredUrls:registry.length,
    galleryDifferences:differences(expectedGallery,new Map(gallery.map(row=>[key(row.product,row.position),row.url]))),
    orderMediaDifferences:differences(expectedSales,new Map(saleImages.map(row=>[key(row.sale,row.position),row.url]))),
    registeredUrlDifferences:differences(expectedRegistry,new Map(registry.map(row=>[key(row.provider,row.asset,row.url),true]))),
    delivery:'preserve-source-urls' as const};
  const {report,review}=result;
  const sourceCounts={...Object.fromEntries(Object.entries(data).map(([name,rows])=>[name,rows.length])),
    publishedOrders:report.financialTotals.sourceShop.orders};
  const targetCounts={...report.converted,...counts};
  const integrityMatched=report.replayStable&&report.preservedHashes===report.sourceAccounts&&
    targetCounts.accounts===report.sourceAccounts&&targetCounts.products===data.products.length&&
    counts.categories===data.categories.length&&counts.campaigns===data.campaigns.length&&
    [report.financialDifferences,report.salesAggregateDifferences,report.orderLineDifferences,report.campaignDifferences,
      report.stockSourceDifferences,report.stockJournalDifferences,report.passwordHashDifferences,report.unclassifiedCollections,
      report.converted.sessions,report.converted.message_jobs,media.galleryDifferences,media.orderMediaDifferences,
      media.registeredUrlDifferences].every(count=>count===0);
  const knownCarts=new Set(review.orphanCarts.map(row=>row.sourceId));
  const knownHolds=review.sales.filter(row=>row.notes.includes('unresolved_original_inventory'));
  const unexplained=Boolean(report.first.admins.review||report.first.sales.review||report.first.sales.held||
    report.first.campaign.review||report.first.campaign.held||report.first.assets.review||report.first.assets.held||
    report.first.salesProtectedHolds||report.first.invalidMovements||report.first.invalidReceipts||report.converted.campaign_holds||
    report.converted.order_holds!==knownHolds.length||review.commerce.some(row=>row.source!=='cart'||!knownCarts.has(row.id)||
      row.notes.length!==1||row.notes[0]!=='unknown_customer'));
  const retainedExceptions={orphanCarts:knownCarts.size,inventoryHolds:knownHolds.length,unconfirmedProductImages:review.unconfirmedImages.length};
  const retained=Object.values(retainedExceptions).some(count=>count>0);
  const outcome=!integrityMatched||unexplained||(result.blocked&&!retained)?'review':retained?'retained-exceptions':'ready';
  return {outcome,integrityMatched,sourceCounts,targetCounts,media,retainedExceptions,report} as const;
}

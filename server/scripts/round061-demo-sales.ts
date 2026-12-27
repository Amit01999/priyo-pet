import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {openPostgres} from '../src/db/postgres/client.js';
import {postgresCommerceRepository} from '../src/db/postgres/commerce/repository.js';
import {importSalesFixture} from '../src/db/postgres/sales/legacy.js';

const local=new URL('../postgres.local/dev/',import.meta.url);
const idFor=(day:string,index:number)=>createHash('sha256').update('priyopet-round061:'+day+':'+index).digest('hex').slice(0,24);

async function main() {
  if(process.argv[2]!=='dev')throw new Error('Run with the explicit dev target');
  const env=Object.fromEntries((await readFile(new URL('local-demo.env',local),'utf8')).trim().split(/\r?\n/).map(line=>{
    const separator=line.indexOf('=');
    return [line.slice(0,separator),line.slice(separator+1)];
  }));
  if(env.PRIYOPET_SQL_ISOLATED!=='1'||env.NODE_ENV!=='development')throw new Error('Isolated development profile required');
  const fixture=JSON.parse(await readFile(new URL('demo-records.json',local),'utf8')) as {fixtureDay:string};
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fixture.fixtureDay))throw new Error('Run the base local demo setup first');
  const db=await openPostgres('dev',{POSTGRES_DATABASE_URL:env.POSTGRES_DATABASE_URL});
  try {
    const {rows:accounts}=await db.pool.query<{realm:string;public_id:string}>(`SELECT realm,public_id FROM priyopet_identity.accounts
      WHERE ((realm='customer' AND email LIKE '%.priyopet.demo@example.test') OR
        (realm='staff' AND staff_role='admin' AND email LIKE '%.priyopet.demo@example.test')) AND active
      ORDER BY public_id`);
    const customer=accounts.find(row=>row.realm==='customer');
    const admin=accounts.find(row=>row.realm==='staff');
    const {rows:products}=await db.pool.query<{public_id:string;name:string}>(`
      SELECT p.public_id,p.name
      FROM priyopet_commerce.products p JOIN priyopet_commerce.skus s ON s.product_id=p.id AND s.variant_id IS NULL
      WHERE p.slug IN('priyopet-demo-grooming-brush','priyopet-demo-feeding-bowl','priyopet-demo-travel-mat')
      AND p.name LIKE 'Demo · %' ORDER BY p.slug`);
    if(!customer||!admin||products.length!==3)throw new Error('Synthetic identities and catalogue items are required');
    // Stable fixture prices reflect the original synthetic snapshots, independent of later catalogue edits.
    const amounts=[[630,590],[420,375],[1250,1100]];
    const orders=[2,3,5,6,7,9,11,12,15,17,19,21,23,25,26,28].map((offset,index)=>{
      const _id=idFor(fixture.fixtureDay,index), product=products[index%products.length];
      const [regular,selling]=amounts[index%amounts.length];
      const quantity=1+(index*7)%4,subtotal=quantity*selling;
      const createdAt=new Date(Date.parse(fixture.fixtureDay+'T12:00:00+06:00')-offset*86400000);
      const verifiedAt=new Date(createdAt.getTime()+45*60000);
      return {_id,customerId:customer.public_id,orderNumber:'DEMO-R061-'+_id.slice(0,10).toUpperCase(),createdAt,updatedAt:verifiedAt,
        orderStatus:'Delivered',paymentStatus:'Verified',paymentMethod:'bKash',paymentConfirmedByUser:true,
        paymentReference:'ROUND061-DEMO-'+_id,paymentAmount:subtotal,verifiedBy:admin.public_id,verifiedAt,
        shippingName:'Demo customer',shippingPhone:'01700000996',shippingAddress:'Synthetic historical record',
        shippingDistrict:'Khulna',notes:'Synthetic historical import for local UI review; no money moved.',
        subtotal,deliveryCharge:0,total:subtotal,items:[{productId:product.public_id,name:product.name,
          unitPriceRegular:regular,unitPriceDiscounted:selling,lineTotal:subtotal,quantity}],
        statusHistory:[{status:'Delivered',at:verifiedAt,changedBy:admin.public_id}]};
    });
    // These fixtures represent historical imports. Opening inventory already excludes these fictional orders.
    const result=await importSalesFixture(postgresCommerceRepository(db.pool),{orders,movements:orders.map(order=>({
      _id:order._id+':Reserve:0',orderId:order._id,productId:order.items[0].productId,kind:'Reserve',status:'Applied',updatedAt:order.createdAt,
    }))});
    const count=(state:string)=>result.results.filter(row=>row.state===state).length;
    console.info('Historical demo sales:',{imported:count('imported'),existing:count('existing'),review:count('review')});
    if(count('imported')+count('existing')!==orders.length)throw new Error('One or more synthetic orders need review');
  } finally {await db.close();}
}
void main().catch(error=>{console.error(error instanceof Error?error.message:'Synthetic history import failed');process.exitCode=1;});

import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSalesFixture, type SalesFixture } from './salesFixture.js';
import { simple } from './commerceFixture.js';

let f: SalesFixture;
beforeAll(async () => { f = await createSalesFixture(); });
afterAll(async () => f?.dispose());

it('inspects selective owner history, payment search, movement history and summary plans on 3000 synthetic sales', async () => {
  const namespace = `"${f.namespace}_sales"`;
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Plan fixture SKU' });
  const { rows: [sku] } = await f.pool.query<{ id: string; product_id: string }>(
    `select s.id, s.product_id from "${f.namespace}".skus s join "${f.namespace}".products p on p.id=s.product_id where p.public_id=$1`, [p._id]);
  const owner = await f.member();
  const other = await f.member();
  const client = await f.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      with seed as (select n, lpad(to_hex(n),24,'0') source_id from generate_series(1,3000) g(n)),
      inserted as (insert into ${namespace}.orders
        (public_id,legacy_id,order_number,owner_id,shipping_name,shipping_phone,shipping_address,shipping_district,subtotal_minor,delivery_minor,total_minor,created_at,updated_at)
        select source_id,source_id,'PLAN-'||n,case when n between 971 and 984 then $1::uuid else $2::uuid end,
          'Catalogue plan fixture','01700000000','Synthetic lane','Dhaka',1450,6000,7450,now()-n*interval '1 min',now()
        from seed returning id, order_number)
      insert into ${namespace}.shop_payment_claims (order_id,reference,normalized_reference,status,active_claim,amount_minor)
      select id,case when order_number='PLAN-1799' then 'PINPOINT-1799' else 'REF-'||order_number end,
        case when order_number='PLAN-1799' then 'PINPOINT-1799' else 'REF-'||order_number end,'Pending Verification',true,7450
      from inserted`, [owner.id, other.id]);
    await client.query(`with lines as (insert into ${namespace}.order_lines
        (order_id,position,product_id,sku_id,product_public_id,name,quantity,regular_minor,selling_minor,total_minor,legacy)
       select id,0,$1,$2,$3,'Synthetic plan item',1,2000,1450,1450,true from ${namespace}.orders
       returning id,order_id)
      insert into ${namespace}.inventory_movements(sku_id,operation_key,order_id,line_id,kind,delta,source_record,reason,occurred_at)
      select $2,'plan:'||id,order_id,id,'LegacyDeduction',-1,'plan:'||order_id,'Historical plan fixture',now() from lines`,
    [sku.product_id, sku.id, p._id]);
    await client.query('COMMIT');
  } finally { await client.query('ROLLBACK'); client.release(); }
  for (const table of ['orders', 'shop_payment_claims', 'inventory_movements']) await f.pool.query(`VACUUM ANALYZE ${namespace}.${table}`);
  const plans: Record<string, string> = {};
  async function plan(name: string, query: string, parameter: string) {
    const result = await f.pool.query<{ 'QUERY PLAN': { Plan: unknown; 'Execution Time': number }[] }>(`EXPLAIN (ANALYZE, FORMAT JSON) ${query}`, [parameter]);
    const row = result.rows[0]['QUERY PLAN'][0];
    plans[name] = `${JSON.stringify(row.Plan).match(/sales_[a-z_]+_(?:ix|ux)/g)?.join(', ') ?? 'sequential'} (${row['Execution Time']} ms)`;
    return JSON.stringify(row.Plan);
  }
  expect(await plan('owner history', `select * from ${namespace}.orders where owner_id=$1 order by created_at desc nulls last, public_id desc limit 20`, owner.id))
    .toContain('sales_owner_history_ix');
  expect(await plan('payment substring', `select * from ${namespace}.shop_payment_claims where reference ilike $1`, '%PINPOINT%'))
    .toContain('sales_claim_search_ix');
  expect(await plan('movement history', `select * from ${namespace}.inventory_movements where sku_id=$1 order by occurred_at desc nulls last,id limit 10`, sku.id))
    .toContain('sales_movement_history_ix');
  expect(await plan('summary', `select count(*), sum(c.amount_minor) filter (where c.status='Verified')
    from ${namespace}.orders o join ${namespace}.shop_payment_claims c on c.order_id=o.id where o.owner_id=$1`, owner.id))
    .toContain('sales_owner_history_ix');
  expect((await f.reads.mySummary(owner)).totalOrders).toBe(14);
  expect((await f.reads.staffOrders(f.staff, { search: 'PINPOINT' })).total).toBe(1);
  console.info('Sales synthetic query plans', plans);
}, 30_000);

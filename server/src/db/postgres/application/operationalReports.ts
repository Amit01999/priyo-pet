import type { Express } from 'express';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { calendarDate } from '../../../validators/primitives.js';
import { toCsv } from '../../../utils/csv.js';
import { readWorkspaceSettings } from './governance.js';
import { readOperatingPolicy } from './operatingPolicy.js';
import { workspacePdf } from './prescriptions.js';
import { auditWorkspace, first, operational, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';
import { escapeLike } from '../commerce/repository.js';

const periodFields=z.object({from:calendarDate,to:calendarDate,format:z.enum(['json','csv','pdf']).default('json'),
  group:z.enum(['day','month']).default('day'),locale:z.enum(['bn-BD','en-BD']).default('en-BD')}).strict();
const validPeriod=(p:{from:string;to:string})=>p.to>=p.from&&Date.parse(p.to)-Date.parse(p.from)<=366*86_400_000;
const periodError='Choose a date range of at most 366 days';
const period=periodFields.refine(validPeriod,periodError);
export const productReportInput=periodFields.extend({
  channel:z.enum(['pharmacy','pos-shop','web-verified']).optional(),
  search:z.string().trim().max(160).optional(),
  breakdown:z.enum(['sku','product']).default('sku'),
}).refine(validPeriod,periodError);
type Period=z.infer<typeof period>;
type Column={key:string;header:string;bengali?:string};
type ReportRow=Record<string,string|number|null>;
const bengaliHeaders:Record<string,string>={
 day:'ঢাকার তারিখ',invoice_count:'ইস্যু করা চালান',issued_minor:'বিল (পয়সা)',collected_minor:'জমা (পয়সা)',
 refunded_minor:'ফেরত (পয়সা)',net_receipts_minor:'নিট জমা (পয়সা)',shop_verified_minor:'যাচাইকৃত দোকান পরিশোধ (পয়সা)',
 shop_refunded_minor:'দোকানের নথিভুক্ত ফেরত (পয়সা)',shop_credit_minor:'দোকানের ক্রেডিট (পয়সা)',
 channel:'বিক্রয় মাধ্যম',sku:'SKU',label:'পণ্য',units:'একক',gross_minor:'মোট',discount_minor:'ছাড়',
 sales_minor:'ছাড়ের পর',return_intake:'গৃহীত ফেরতের একক',cogs_minor:'উপলব্ধ ক্রয়মূল্য',gross_margin_minor:'উপলব্ধ স্থূল লাভ',
 settled_refunds_minor:'নথিভুক্ত ফেরত',credit_minor:'নথিভুক্ত ক্রেডিট',after_allocations_minor:'নথিভুক্ত সমন্বয়ের পর',
 doctor:'চিকিৎসক',appointments:'অ্যাপয়েন্টমেন্ট',completed:'সম্পন্ন',cancelled:'বাতিল',no_show:'অনুপস্থিত',name:'ওষুধ',
 available:'বর্তমান উপলব্ধ',expired:'মেয়াদোত্তীর্ণ একক',near_expiry:'পরবর্তী ৬০ দিন',purchase_priority:'পুনঃক্রয় সীমা',
 sold:'নির্বাচিত সময়ে বিক্রি',adjustments:'এককের নিট সমন্বয়',movement_band:'অনুমোদিত বিক্রয় গতি',
 classification:'ক্ষতির শ্রেণি',postings:'চলাচল',cost_minor:'নথিভুক্ত মূল্য (পয়সা)',
};

async function result(ctx:ActionContext,p:Period,name:string,title:string,rows:ReportRow[],columns:Column[]) {
  await auditWorkspace(ctx,'report.viewed',name);
  if(p.format==='json') return rows;
  ctx.res.set('Content-Disposition','attachment; filename="'+name+'.'+p.format+'"');
  const labels=p.locale==='bn-BD'?columns.map(column=>({...column,header:column.bengali??bengaliHeaders[column.key]??column.header})):columns;
  if(p.format==='csv') {
    ctx.res.type('text/csv');
    return Buffer.from('\uFEFF'+toCsv(rows,labels));
  }
  ctx.res.type('application/pdf');
  return workspacePdf(title,[p.from+' – '+p.to,labels.map(column=>column.header).join(' · '),
    ...rows.map(row=>columns.map(column=>String(row[column.key]??'—')).join(' · '))]);
}

function dayRange(value:SQL,p:Pick<Period,'from'|'to'>) {
  return sql`${value} >= ${p.from}::date::timestamp AT TIME ZONE 'Asia/Dhaka'
   AND ${value} < (${p.to}::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka'`;
}

export function mountOperationalReports(app:Express,api:string,handle:WorkspaceHandler){
  app.get(api+'/reports/daily-finance',handle(operational,async(ctx)=>{
    const p=period.parse(ctx.req.query);
    const rows=(await ctx.tx.db.execute<ReportRow>(sql`WITH days AS (
      SELECT generate_series(${p.from}::date,${p.to}::date,interval '1 day')::date AS day
    ), issues AS (
      SELECT (issued_at AT TIME ZONE 'Asia/Dhaka')::date AS day,sum(total_minor) AS issued,count(*) AS invoices
      FROM priyopet_workspace.invoices WHERE status='issued' AND ${dayRange(sql`issued_at`,p)} GROUP BY 1
    ), receipts AS (
      SELECT (recorded_at AT TIME ZONE 'Asia/Dhaka')::date AS day,sum(amount_minor) AS collected
      FROM priyopet_workspace.receipts WHERE ${dayRange(sql`recorded_at`,p)} GROUP BY 1
    ), refunds AS (
      SELECT (d.decided_at AT TIME ZONE 'Asia/Dhaka')::date AS day,sum(r.requested_minor) AS refunded
      FROM priyopet_workspace.refund_decisions d JOIN priyopet_workspace.refund_requests r ON r.id=d.request_id
      WHERE d.approved AND ${dayRange(sql`d.decided_at`,p)} GROUP BY 1
    ), web_collected AS (
      SELECT (d.decision_at AT TIME ZONE 'Asia/Dhaka')::date AS day,sum(c.amount_minor) AS verified_shop
      FROM priyopet_sales.shop_payment_decisions d JOIN priyopet_sales.shop_payment_claims c ON c.order_id=d.order_id
      WHERE d.outcome='Verified' AND ${dayRange(sql`d.decision_at`,p)} GROUP BY 1
    ), web_adjustments AS (
      SELECT (p.posted_at AT TIME ZONE 'Asia/Dhaka')::date AS day,
        sum(d.amount_minor) FILTER(WHERE d.outcome='refund') AS web_refunds,
        sum(d.amount_minor) FILTER(WHERE d.outcome='credit_adjustment') AS web_credits
      FROM priyopet_workspace.web_return_postings p JOIN priyopet_workspace.web_return_decisions d ON d.request_id=p.request_id
      WHERE ${dayRange(sql`p.posted_at`,p)} GROUP BY 1
    )
    SELECT to_char(days.day,'YYYY-MM-DD') AS day,coalesce(invoices,0)::text AS invoice_count,coalesce(issued,0)::text AS issued_minor,
      coalesce(collected,0)::text AS collected_minor,coalesce(refunded,0)::text AS refunded_minor,
      (coalesce(collected,0)-coalesce(refunded,0))::text AS net_receipts_minor,coalesce(verified_shop,0)::text AS shop_verified_minor,
      coalesce(web_refunds,0)::text AS shop_refunded_minor,coalesce(web_credits,0)::text AS shop_credit_minor
    FROM days LEFT JOIN issues USING(day) LEFT JOIN receipts USING(day) LEFT JOIN refunds USING(day)
    LEFT JOIN web_collected USING(day) LEFT JOIN web_adjustments USING(day) ORDER BY days.day`)).rows;
    const totals=new Map<string,ReportRow>();
    if(p.group==='month') for(const row of rows) {
      const month=String(row.day).slice(0,7);
      const total=totals.get(month)??{day:month};
      for(const [field,value] of Object.entries(row)) {
        if(field!=='day') total[field]=(BigInt(total[field]??0)+BigInt(value??0)).toString();
      }
      totals.set(month,total);
    }
    const monthly=p.group==='month';
    return result(ctx,p,monthly?'monthly-finance':'daily-finance',
      monthly?'মাসিক আর্থিক কার্যক্রম / Monthly finance · poisha':'দৈনিক আর্থিক কার্যক্রম / Daily finance · poisha',
      monthly?[...totals.values()]:rows,[
      {key:'day',header:'Dhaka date'},{key:'invoice_count',header:'Issued invoices'},{key:'issued_minor',header:'Billed (poisha)'},
      {key:'collected_minor',header:'Collected (poisha)'},{key:'refunded_minor',header:'Refunded (poisha)'},
      {key:'net_receipts_minor',header:'Net receipts (poisha)'},{key:'shop_verified_minor',header:'Verified shop payments (poisha)'},
      {key:'shop_refunded_minor',header:'Posted shop refunds (poisha)'},{key:'shop_credit_minor',header:'Posted shop credit adjustments (poisha)'},
    ]);
  }));
  app.get(api+'/reports/products',handle(operational,async(ctx)=>{
    const p=productReportInput.parse(ctx.req.query);
    const term=p.search?escapeLike(p.search):null;
    const byProduct = p.breakdown === 'product';
    const clinicKey=byProduct?sql`coalesce(l.medicine_id::text,product.public_id)`:
      sql`coalesce(l.medicine_id,l.shop_sku_id)::text`;
    const clinicCode=byProduct?sql`coalesce(product.public_id,l.sku)`:sql`l.sku`;
    const clinicLabel=byProduct?sql`coalesce(product.name,l.label)`:sql`l.label`;
    const catalogue=byProduct?sql`LEFT JOIN priyopet_commerce.skus sku ON sku.id=l.shop_sku_id
      LEFT JOIN priyopet_commerce.products product ON product.id=sku.product_id`:sql``;
    const webKey=byProduct?sql`l.product_public_id`:sql`coalesce(l.sku_id::text,l.variant_public_id,l.product_public_id)`;
    const webCode=byProduct?sql`l.product_public_id`:sql`coalesce(l.variant_public_id,l.product_public_id)`;
    const webLabel=byProduct?sql`l.name`:sql`concat_ws(' · ',l.name,l.variant_label)`;
    const rows=(await ctx.tx.db.execute<ReportRow>(sql`WITH sale_lines AS (
      SELECT CASE WHEN l.medicine_id IS NOT NULL THEN 'pharmacy' ELSE 'pos-shop' END AS channel,
        ${clinicKey} AS sku_key,${clinicCode} AS sku,${clinicLabel} AS label,l.quantity AS units,
        l.quantity::numeric*l.unit_minor AS gross,l.discount_minor AS discount,
        l.quantity::numeric*l.unit_minor-l.discount_minor AS proceeds,
        CASE WHEN l.quantity=cost.units THEN cost.amount END AS cost
      FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
      ${catalogue}
      LEFT JOIN LATERAL (
        SELECT sum(a.units) AS units,sum(a.units::numeric*a.cost_minor) AS amount FROM priyopet_workspace.invoice_allocations a
        WHERE a.line_id=l.id AND l.medicine_id IS NOT NULL
        UNION ALL SELECT sum(a.units),sum(a.units::numeric*a.cost_minor)
        FROM priyopet_workspace.shop_lot_allocations a JOIN priyopet_sales.inventory_movements m ON m.id=a.movement_id
        WHERE m.sku_id=l.shop_sku_id AND m.operation_key='clinic-invoice:'||l.id::text
      ) cost ON cost.units IS NOT NULL
      WHERE i.status='issued' AND (l.medicine_id IS NOT NULL OR l.shop_sku_id IS NOT NULL) AND ${dayRange(sql`i.issued_at`,p)}
      UNION ALL
      SELECT 'web-verified',${webKey},${webCode},${webLabel},l.quantity,
        l.quantity::numeric*l.regular_minor,l.discount_minor,l.total_minor,
        CASE WHEN l.quantity=cost.units THEN cost.amount END
      FROM priyopet_sales.order_lines l JOIN priyopet_sales.shop_payment_decisions d ON d.order_id=l.order_id AND d.outcome='Verified'
      LEFT JOIN LATERAL (SELECT sum(a.units) AS units,sum(a.units::numeric*a.cost_minor) AS amount
        FROM priyopet_workspace.shop_lot_allocations a JOIN priyopet_sales.inventory_movements m ON m.id=a.movement_id
        WHERE m.order_id=l.order_id AND m.line_id=l.id AND m.kind='Deduction') cost ON true
      WHERE ${dayRange(sql`d.decision_at`,p)}
    ), return_activity AS (
      SELECT 'pharmacy' AS channel,l.medicine_id::text AS sku_key,l.sku,l.label,r.units AS returned,0::bigint AS refund,0::bigint AS credit
      FROM priyopet_workspace.product_returns r JOIN priyopet_workspace.invoice_lines l ON l.id=r.line_id
      WHERE ${dayRange(sql`r.created_at`,p)}
      UNION ALL
      SELECT 'pharmacy',l.medicine_id::text,l.sku,l.label,0,x.amount_minor,0
      FROM priyopet_workspace.product_refund_allocations x JOIN priyopet_workspace.product_returns r ON r.id=x.return_id
      JOIN priyopet_workspace.invoice_lines l ON l.id=r.line_id WHERE ${dayRange(sql`x.recorded_at`,p)}
      UNION ALL
      SELECT 'web-verified',${webKey},${webCode},${webLabel},r.units,0,0
      FROM priyopet_workspace.web_return_intakes i JOIN priyopet_workspace.web_return_requests r ON r.id=i.request_id
      JOIN priyopet_sales.order_lines l ON l.id=r.line_id WHERE i.outcome='received' AND ${dayRange(sql`i.recorded_at`,p)}
      UNION ALL
      SELECT 'web-verified',${webKey},${webCode},${webLabel},0,
        CASE WHEN d.outcome='refund' THEN d.amount_minor ELSE 0 END,CASE WHEN d.outcome='credit_adjustment' THEN d.amount_minor ELSE 0 END
      FROM priyopet_workspace.web_return_postings p JOIN priyopet_workspace.web_return_decisions d ON d.request_id=p.request_id
      JOIN priyopet_workspace.web_return_requests r ON r.id=p.request_id JOIN priyopet_sales.order_lines l ON l.id=r.line_id
      WHERE ${dayRange(sql`p.posted_at`,p)}
    ), attributed AS (
      SELECT channel,sku_key,max(sku) AS sku,max(label) AS label,sum(returned) AS returned,sum(refund) AS refund,sum(credit) AS credit
      FROM return_activity GROUP BY channel,sku_key
    ), combined AS (
      SELECT channel,sku_key,max(sku) AS sku,max(label) AS label,sum(units)::text AS units,sum(gross)::text AS gross_minor,
        CASE WHEN bool_and(discount IS NOT NULL) THEN sum(discount)::text END AS discount_minor,sum(proceeds)::text AS sales_minor,
        CASE WHEN bool_and(cost IS NOT NULL) THEN sum(cost)::text END AS cogs_minor,
        CASE WHEN bool_and(cost IS NOT NULL) THEN (sum(proceeds)-sum(cost))::text END AS gross_margin_minor
      FROM sale_lines GROUP BY channel,sku_key
    )
    SELECT coalesce(c.channel,a.channel)||':'||coalesce(c.sku_key,a.sku_key) AS id,coalesce(c.channel,a.channel) AS channel,
      coalesce(c.sku_key,a.sku_key) AS sku_key,coalesce(c.sku,a.sku) AS sku,coalesce(c.label,a.label) AS label,
      coalesce(c.units,'0') AS units,coalesce(c.gross_minor,'0') AS gross_minor,c.discount_minor,coalesce(c.sales_minor,'0') AS sales_minor,
      c.cogs_minor,c.gross_margin_minor,a.returned::text AS return_intake,a.refund::text AS settled_refunds_minor,
      a.credit::text AS credit_minor,
      CASE WHEN coalesce(c.channel,a.channel)<>'pos-shop' THEN
        (coalesce(c.sales_minor::numeric,0)-coalesce(a.refund,0)-coalesce(a.credit,0))::text END AS after_allocations_minor
    FROM combined c FULL JOIN attributed a ON c.channel=a.channel AND c.sku_key=a.sku_key
    WHERE true
    ${p.channel?sql`AND coalesce(c.channel,a.channel)=${p.channel}`:sql``}
    ${term?sql`AND (coalesce(c.sku,a.sku) ILIKE ${term} OR coalesce(c.label,a.label) ILIKE ${term})`:sql``}
    ORDER BY channel,coalesce(c.units::numeric,0) DESC,sku_key`)).rows;
    return result(ctx,p,'product-sales','পণ্য বিক্রয় / Product sales · poisha',rows,[
      {key:'channel',header:'Channel / basis'},
      {key:'sku',header:byProduct?'Product ID or medicine code':'SKU',bengali:byProduct?'পণ্যের আইডি বা ওষুধের কোড':undefined},
      {key:'label',header:'Product'},{key:'units',header:'Units'},
      {key:'gross_minor',header:'Gross'},{key:'discount_minor',header:'Discount'},{key:'sales_minor',header:'After discounts'},
      {key:'return_intake',header:'Return intake units'},{key:'cogs_minor',header:'Known COGS'},{key:'gross_margin_minor',header:'Known gross margin'},
      {key:'settled_refunds_minor',header:'Posted / allocated refunds'},{key:'credit_minor',header:'Posted credit adjustments'},
      {key:'after_allocations_minor',header:'Sales less recorded adjustments'},
    ]);
  }));
  app.get(api+'/reports/doctor-visits',handle(operational,async(ctx)=>{
    const p=period.parse(ctx.req.query);
    const rows=(await ctx.tx.db.execute<ReportRow>(sql`SELECT d.public_id AS id,d.name AS doctor,
      count(*)::int AS appointments,count(*) FILTER(WHERE a.status='completed')::int AS completed,
      count(*) FILTER(WHERE a.status='cancelled')::int AS cancelled,
      count(*) FILTER(WHERE a.status='no_show')::int AS no_show
      FROM priyopet_workspace.clinic_appointments a JOIN priyopet_identity.accounts d ON d.id=a.doctor_id
      WHERE ${dayRange(sql`a.starts_at`,p)} GROUP BY d.public_id,d.name ORDER BY d.name,d.public_id`)).rows;
    return result(ctx,p,'doctor-visits','চিকিৎসকের পরামর্শ / Doctor visits',rows,[
      {key:'doctor',header:'Doctor'},{key:'appointments',header:'Appointments'},{key:'completed',header:'Completed'},
      {key:'cancelled',header:'Cancelled'},{key:'no_show',header:'No-show'},
    ]);
  }));
  app.get(api+'/reports/inventory',handle(operational,async(ctx)=>{
    const p=period.parse(ctx.req.query);
    const policy=(await readWorkspaceSettings(ctx.tx)).settings;
    const expiryDays=(await readOperatingPolicy(ctx.tx)).value.expiryAlertDays;
    const approved=process.env.PRIYOPET_SQL_VELOCITY_POLICY_APPROVED==='1'&&policy.inventoryVelocityDays!==null;
    const rows=(await ctx.tx.db.execute<ReportRow>(sql`WITH counts AS (
      SELECT m.id,m.sku,m.name,m.low_units,coalesce(sum(l.on_hand) FILTER(WHERE l.state='sellable' AND l.expires_on>day.today),0) AS available,
        coalesce(sum(l.on_hand) FILTER(WHERE l.expires_on<=day.today),0) AS expired,
        coalesce(sum(l.on_hand) FILTER(WHERE l.expires_on>day.today AND l.expires_on<=day.today+${expiryDays}::int),0) AS near_expiry
      FROM priyopet_workspace.medicines m
      CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date AS today) day
      LEFT JOIN priyopet_workspace.stock_lots l ON l.medicine_id=m.id
      WHERE m.archived_at IS NULL GROUP BY m.id
    ), moves AS (
      SELECT l.medicine_id,
        coalesce(sum(-x.units) FILTER(WHERE x.kind='sale' AND ${dayRange(sql`x.occurred_at`,p)}),0) AS sold,
        coalesce(sum(x.units) FILTER(WHERE x.kind='adjustment' AND ${dayRange(sql`x.occurred_at`,p)}),0) AS adjustment,
        coalesce(sum(-x.units) FILTER(WHERE x.kind='sale' AND (x.occurred_at AT TIME ZONE 'Asia/Dhaka')::date
          BETWEEN (now() AT TIME ZONE 'Asia/Dhaka')::date-${policy.inventoryVelocityDays??0}::int+1 AND (now() AT TIME ZONE 'Asia/Dhaka')::date),0) AS velocity
      FROM priyopet_workspace.stock_movements x JOIN priyopet_workspace.stock_lots l ON l.id=x.lot_id GROUP BY l.medicine_id
    ), returns AS (
      SELECT l.medicine_id,sum(r.units) AS returned FROM priyopet_workspace.product_returns r
      JOIN priyopet_workspace.stock_lots l ON l.id=r.lot_id WHERE ${dayRange(sql`r.created_at`,p)} GROUP BY l.medicine_id
    )
    SELECT c.id,c.sku,c.name,c.available::text,c.expired::text,c.near_expiry::text,
      CASE WHEN c.available<c.low_units THEN 'reorder' ELSE 'within threshold' END AS purchase_priority,
      coalesce(m.sold,0)::text AS sold,coalesce(m.adjustment,0)::text AS adjustments,coalesce(r.returned,0)::text AS return_intake,
      CASE WHEN NOT ${approved} THEN NULL WHEN coalesce(m.velocity,0)>=${policy.inventoryFastUnits??0} THEN 'fast'
           WHEN coalesce(m.velocity,0)<=${policy.inventorySlowUnits??0} THEN 'slow' ELSE 'regular' END AS movement_band
    FROM counts c LEFT JOIN moves m ON m.medicine_id=c.id LEFT JOIN returns r ON r.medicine_id=c.id
    ORDER BY (c.available<c.low_units) DESC,c.name,c.id`)).rows;
    return result(ctx,p,'inventory-activity','মজুত কার্যক্রম / Inventory activity',rows,[
      {key:'sku',header:'SKU'},{key:'name',header:'Medicine'},{key:'available',header:'Available now'},{key:'expired',header:'Expired units'},
      {key:'near_expiry',header:`Next ${expiryDays} days`},{key:'purchase_priority',header:'Reorder threshold'},
      {key:'sold',header:'Sold in range'},{key:'adjustments',header:'Net unit adjustments'},
      {key:'return_intake',header:'Return intake units'},{key:'movement_band',header:'Approved velocity band'},
    ]);
  }));
  app.get(api+'/reports/inventory-losses',handle(operational,async(ctx)=>{
    const p=period.parse(ctx.req.query);
    const rows=(await ctx.tx.db.execute<ReportRow>(sql`SELECT m.id::text||':'||x.classification AS id,m.sku,m.name,x.classification,
      count(*)::text AS postings,sum(-s.units)::text AS units,sum(-s.units::numeric*s.cost_minor)::text AS cost_minor
      FROM priyopet_workspace.stock_losses x JOIN priyopet_workspace.stock_movements s ON s.id=x.movement_id
      JOIN priyopet_workspace.stock_lots l ON l.id=s.lot_id JOIN priyopet_workspace.medicines m ON m.id=l.medicine_id
      WHERE ${dayRange(sql`s.occurred_at`,p)} GROUP BY m.id,x.classification ORDER BY m.name,m.sku,x.classification`)).rows;
    return result(ctx,p,'inventory-losses','মজুত ক্ষতির প্রতিবেদন / Inventory losses · poisha',rows,[
      {key:'sku',header:'SKU'},{key:'name',header:'Medicine'},{key:'classification',header:'Loss class'},
      {key:'postings',header:'Movements'},{key:'units',header:'Units removed'},{key:'cost_minor',header:'Recorded cost (poisha)'},
    ]);
  }));
  app.get(api+'/dashboard/management',handle(operational,async({tx})=>{
    const expiryDays=(await readOperatingPolicy(tx)).value.expiryAlertDays;
    const summary=await first(tx,sql`WITH clock AS (SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date AS day)
      SELECT
      (SELECT count(*)::int FROM priyopet_workspace.clients WHERE archived_at IS NULL) AS clients,
      (SELECT count(*)::int FROM priyopet_workspace.pets WHERE archived_at IS NULL) AS pets,
      (SELECT count(*)::int FROM priyopet_workspace.clients c,clock WHERE c.archived_at IS NULL
        AND (c.created_at AT TIME ZONE 'Asia/Dhaka')::date>=date_trunc('month',clock.day)::date) AS new_month,
      (SELECT count(*)::int FROM priyopet_workspace.cash_sessions x,clock WHERE x.business_day=clock.day AND x.closed_at IS NOT NULL) AS drawers_closed,
      (SELECT count(*)::int FROM priyopet_workspace.cash_sessions x,clock WHERE x.business_day=clock.day AND x.closed_at IS NULL) AS drawers_open,
      (SELECT count(*)::int FROM priyopet_workspace.stock_lots l,clock WHERE l.on_hand>0 AND l.expires_on<=clock.day) AS expired_lots,
      (SELECT count(*)::int FROM priyopet_workspace.stock_lots l,clock WHERE l.on_hand>0 AND l.expires_on BETWEEN clock.day+1 AND clock.day+${expiryDays}::int) AS nearly_expired,
      (SELECT count(*)::int FROM priyopet_workspace.current_preventive_due r,clock
        WHERE r.due_on BETWEEN clock.day AND clock.day+7) AS preventive_due,
      coalesce((SELECT sum(amount_minor) FROM priyopet_workspace.receipts r,clock WHERE (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date>=date_trunc('month',clock.day)::date),0)::text AS month_collected_minor,
      coalesce((SELECT sum(GREATEST(0,i.total_minor-COALESCE(pay.received,0))) FROM priyopet_workspace.invoices i
        LEFT JOIN LATERAL (SELECT sum(r.amount_minor) AS received FROM priyopet_workspace.receipts r WHERE r.invoice_id=i.id) pay ON true
        WHERE i.status='issued'),0)::text AS outstanding_minor`);
    const {rows:trend}=await tx.db.execute(sql`SELECT to_char(i.issued_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS day,
      sum(l.quantity*l.unit_minor-l.discount_minor) FILTER(WHERE l.service_id IS NOT NULL)::text AS service_minor,
      sum(l.quantity*l.unit_minor-l.discount_minor) FILTER(WHERE l.service_id IS NULL)::text AS product_minor
      FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id AND i.status='issued'
      WHERE (i.issued_at AT TIME ZONE 'Asia/Dhaka')::date >= (now() AT TIME ZONE 'Asia/Dhaka')::date-29
      GROUP BY 1 ORDER BY 1`);
    const {rows:top}=await tx.db.execute(sql`SELECT l.sku,l.label,sum(l.quantity)::text AS units
      FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id AND i.status='issued'
      WHERE (l.medicine_id IS NOT NULL OR l.shop_sku_id IS NOT NULL)
        AND (i.issued_at AT TIME ZONE 'Asia/Dhaka')::date >= (now() AT TIME ZONE 'Asia/Dhaka')::date-29
      GROUP BY l.sku,l.label ORDER BY sum(l.quantity) DESC,l.sku,l.label LIMIT 10`);
    return {summary,trend,top,asOf:new Date().toISOString()};
  }));
}

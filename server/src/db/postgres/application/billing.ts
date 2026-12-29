import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { formatDhakaTimestamp } from '../../../localization/display.js';
import { hashToken } from '../../../utils/tokens.js';
import { auditWorkspace, first, label, operational, pagination, reception, uuid, type ActionContext, type WorkspaceHandler } from './workspaceSupport.js';
import { deductFefo, money } from './inventory.js';
import { workspacePdf } from './prescriptions.js';
import { advanceStockProducts, lockStockProducts, writeStockEffect } from '../sales/stock.js';
import { issueVerification, verificationForDocument } from './verifications.js';
import { documentDeliveryInput, enqueuePrivateDocument } from './documentDelivery.js';
import { documentBranding,snapshotDocumentBranding,type DocumentLogoReader } from './documentBranding.js';
import { readOperatingPolicy } from './operatingPolicy.js';

const financeEnabled = () => process.env.PRIYOPET_SQL_FINANCE_POSTING_APPROVED === '1';
const dispensingEnabled=()=>process.env.PRIYOPET_SQL_PRESCRIPTION_DISPENSE_APPROVED==='1';
const cashierRoles = [...reception,...operational];
const approvals = [...operational];
export const invoiceDirectory=pagination.extend({status:z.enum(['draft','issued','void']).optional(),clientId:uuid.optional()});
const amount = money.refine((value) => value > 0n, 'Amount must be positive');
export const receiptInput=z.object({key:uuid,tender:z.enum(['cash','bkash','nagad','card','bank']),
  amount,reference:label.optional()}).strict();
const lineInput = z.discriminatedUnion('kind',[
  z.object({ kind:z.literal('medicine'), medicineId:uuid, quantity:z.number().int().min(1).max(10000) }).strict(),
  z.object({ kind:z.literal('service'), serviceId:uuid, quantity:z.number().int().min(1).max(10000) }).strict(),
  z.object({kind:z.literal('prescribed'),prescriptionId:uuid,position:z.number().int().min(1).max(30),
    quantity:z.number().int().min(1).max(10000)}).strict(),
  z.object({ kind:z.literal('shop'), productId:z.string().regex(/^[a-f\d]{24}$/), variantId:z.string().regex(/^[a-f\d]{24}$/).optional(),
    quantity:z.number().int().min(1).max(10000) }).strict(),
]);
const request = z.object({ key:uuid, clientId:uuid, visitId:uuid.optional(), lines:z.array(lineInput).min(1).max(75) }).strict();
export const billingInputs = {
  create:request,
  discount:z.object({lineId:uuid,discount:money,reason:label,revision:z.number().int().nonnegative()}).strict(),
  issue:z.object({confirmed:z.literal(true),revision:z.number().int().nonnegative().optional()}).strict(),
  invoiceFormat:z.object({format:z.enum(['a4','thermal']).default('a4')}),
  refundAllocation:z.object({settlementId:uuid,amount,reason:label}).strict(),
  refund:z.object({receiptId:uuid,amount,reason:label}).strict(),
  authorizeRefund:z.object({detail:label}).strict(),
  decideRefund:z.object({approved:z.boolean(),detail:label,proof:label.optional()}).strict(),
  openCash:z.object({opening:money}).strict(),
  adjustCash:z.object({key:uuid,direction:z.enum(['in','out']),amount,reason:label}).strict(),
  decideCashAdjustment:z.object({approved:z.boolean(),reason:label}).strict(),
  closeCash:z.object({counted:money,note:label}).strict(),
};

function requirePosting() {
  if (!financeEnabled()) throw Forbidden('Financial posting requires an approved billing and payment policy');
}

const asBDT = (minor: string) => {
  const value = BigInt(minor);
  return '৳' + (value / 100n) + '.' + (value % 100n).toString().padStart(2,'0');
};

async function deductShop(ctx:ActionContext,id:string) {
  const {tx}=ctx;
  const {rows}=await tx.db.execute<{ line_id:string;sku_id:string;product_id:string;quantity:number }>(sql`
    SELECT l.id AS line_id,s.id AS sku_id,s.product_id,l.quantity FROM priyopet_workspace.invoice_lines l
    JOIN priyopet_commerce.skus s ON s.id=l.shop_sku_id WHERE l.invoice_id=${id} ORDER BY s.product_id,s.id,l.position`);
  const locked=await lockStockProducts(tx,rows.map(x=>x.product_id));
  for(const line of rows) {
    const row=await first<{ on_hand:string }>(tx,sql`SELECT b.on_hand::text
      FROM priyopet_commerce.stock_balances b JOIN priyopet_commerce.skus s ON s.id=b.sku_id
      JOIN priyopet_commerce.products p ON p.id=s.product_id
      WHERE s.id=${line.sku_id} AND s.enabled AND NOT s.retired AND p.enabled AND p.archived_at IS NULL
        AND (s.variant_id IS NOT NULL)=p.has_variants FOR UPDATE OF b`,'Shop SKU is unavailable');
    const stock=Number(row.on_hand);
    if(stock<line.quantity) throw Conflict('Insufficient shop inventory','OUT_OF_STOCK');
    await writeStockEffect(tx,{skuId:line.sku_id,key:'clinic-invoice:'+line.line_id,kind:'Adjustment',absolute:stock-line.quantity,
      revision:(locked.get(line.product_id)??0)+1,actor:ctx.actor,reason:'Clinic point of sale'});
  }
  await advanceStockProducts(tx,Array.from(locked.keys()),new Date());
}

async function drawer(ctx: ActionContext) {
  return first<{ id:string; opening_minor:string }>(ctx.tx, sql`SELECT id,opening_minor::text FROM priyopet_workspace.cash_sessions
    WHERE cashier=${ctx.actor} AND closed_at IS NULL AND business_day=(now() AT TIME ZONE 'Asia/Dhaka')::date FOR UPDATE`,
    'Open a cash drawer for this business day');
}

export function mountBilling(app: Express, api: string, handle: WorkspaceHandler,documentLogo?:DocumentLogoReader) {
  app.get(api+'/billing/shop-skus',handle(cashierRoles,async ({tx,req})=>{
    const data=pagination.parse(req.query);
    const search='%'+(data.search??'').replace(/[\\%_]/g,'\\$&')+'%';
    return (await tx.db.execute(sql`SELECT p.public_id AS product_id,s.variant_id,p.name || coalesce(' · '||s.label,'') AS label,
      s.selling_minor::text,b.on_hand::text AS available,c.name AS category
      FROM priyopet_commerce.skus s JOIN priyopet_commerce.products p ON p.id=s.product_id JOIN priyopet_commerce.stock_balances b ON s.id=b.sku_id
      LEFT JOIN priyopet_commerce.categories c ON c.id=p.category_id
      WHERE p.enabled AND p.archived_at IS NULL AND s.enabled AND NOT s.retired AND s.selling_minor IS NOT NULL AND b.on_hand>0
      AND (s.variant_id IS NOT NULL)=p.has_variants
      ${data.search?sql`AND (p.name ILIKE ${search} OR s.label ILIKE ${search})`:sql``}
      ORDER BY p.name,p.public_id,s.position LIMIT ${data.limit} OFFSET ${(data.page-1)*data.limit}`)).rows;
  }));
  app.get(api + '/billing/clients', handle(cashierRoles, async ({ tx,req }) => {
    const query = pagination.parse(req.query);
    const search = query.search?.trim().replace(/[\\%_]/g, '\\$&') ?? '';
    return (await tx.db.execute(sql`SELECT id,name,phone FROM priyopet_workspace.clients
      WHERE archived_at IS NULL AND (name ILIKE ${'%' + search + '%'} OR phone ILIKE ${'%' + search + '%'})
      ORDER BY name,id LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`)).rows;
  }));
  app.get(api+'/billing/clients/:id/dispensing',handle(cashierRoles,async({tx,req})=>{
    if(!dispensingEnabled())throw Forbidden('Prescription dispensing is awaiting policy approval');
    const id=uuid.parse(req.params.id);
    const {page,limit}=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT rx.id::text||':'||i.position AS id,rx.id AS prescription_id,i.position,
      i.medicine,m.sku,m.base_unit,v.id AS visit_id,p.name AS pet,rx.version,rx.issued_at
      FROM priyopet_workspace.prescriptions rx JOIN priyopet_workspace.prescription_items i ON i.prescription_id=rx.id
      JOIN priyopet_workspace.visits v ON v.id=rx.visit_id AND v.finalized_at IS NOT NULL
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
      JOIN priyopet_workspace.pets p ON p.id=a.pet_id JOIN priyopet_workspace.clients c ON c.id=p.client_id
      JOIN priyopet_workspace.medicines m ON m.id=i.medicine_id AND m.archived_at IS NULL
      WHERE c.id=${id} AND c.archived_at IS NULL AND p.archived_at IS NULL AND rx.issued_at IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM priyopet_workspace.prescriptions n WHERE n.visit_id=rx.visit_id AND n.issued_at IS NOT NULL AND n.version>rx.version)
      AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.prescription_dispensing d WHERE d.prescription_id=rx.id AND d.prescription_position=i.position)
      ORDER BY rx.issued_at DESC,rx.id,i.position LIMIT ${limit} OFFSET ${(page-1)*limit}`)).rows;
  }));
  app.get(api+'/billing/clients/:id',handle(cashierRoles,async({tx,req})=>{
    const id=uuid.parse(req.params.id);
    return first(tx,sql`SELECT id,name,phone FROM priyopet_workspace.clients
      WHERE id=${id} AND archived_at IS NULL`,'Client is unavailable');
  }));
  app.get(api+'/billing/clients/:id/context',handle(cashierRoles,async({tx,req,actor,role})=>{
    const id=uuid.parse(req.params.id);
    await first(tx,sql`SELECT id FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL`);
    const visits=await tx.db.execute(sql`SELECT v.id,p.name AS pet,v.finalized_at FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      WHERE p.client_id=${id} AND p.archived_at IS NULL AND v.finalized_at IS NOT NULL
      ORDER BY v.finalized_at DESC,v.id LIMIT 50`);
    const balance=await first(tx,sql`SELECT coalesce(sum(greatest(0,i.total_minor-p.collected)),0)::text AS outstanding_minor,
      coalesce(sum(p.collected),0)::text AS collected_minor FROM priyopet_workspace.invoices i
      CROSS JOIN LATERAL (SELECT coalesce(sum(r.amount_minor),0) AS collected FROM priyopet_workspace.receipts r WHERE r.invoice_id=i.id) p
      WHERE i.client_id=${id} AND i.status='issued' ${role==='receptionist'?sql`AND i.created_by=${actor}`:sql``}`);
    return {visits:visits.rows,balance};
  }));
  app.get(api+'/billing/outstanding',handle(cashierRoles,async ({tx,req,actor,role})=>{
    const {page,limit}=pagination.omit({search:true}).strict().parse(req.query);
    const {rows}=await tx.db.execute(sql`WITH balances AS (
      SELECT i.client_id,i.buyer_name,i.issued_at,
        greatest(0,i.total_minor-coalesce((SELECT sum(r.amount_minor) FROM priyopet_workspace.receipts r WHERE r.invoice_id=i.id),0)) AS balance
      FROM priyopet_workspace.invoices i WHERE i.status='issued'
      ${role==='receptionist'?sql`AND i.created_by=${actor}`:sql``}
    ) SELECT client_id AS id,(array_agg(buyer_name ORDER BY issued_at DESC,buyer_name))[1] AS buyer_name,
        count(*)::int AS invoice_count,sum(balance)::text AS outstanding_minor,
        min(issued_at) AS oldest_issued_at FROM balances WHERE balance>0 GROUP BY client_id
      ORDER BY sum(balance) DESC,client_id LIMIT ${limit} OFFSET ${(page-1)*limit}`);
    return rows;
  }));
  app.get(api + '/invoices', handle(cashierRoles, async ({ tx,req,actor,role }) => {
    const page = invoiceDirectory.parse(req.query);
    const search='%'+(page.search??'').replace(/[\\%_]/g,'\\$&')+'%';
    return (await tx.db.execute(sql`SELECT i.id,i.number,i.buyer_name,i.status,i.total_minor::text,i.issued_at,i.revision,
       coalesce((SELECT sum(r.amount_minor) FROM priyopet_workspace.receipts r WHERE r.invoice_id=i.id),0)::text AS collected_minor
       FROM priyopet_workspace.invoices i WHERE
       ${role === 'receptionist' ? sql`i.created_by=${actor}` : sql`true`}
       ${page.status?sql`AND i.status=${page.status}`:sql``}
       ${page.clientId?sql`AND i.client_id=${page.clientId}`:sql``}
       ${page.search?sql`AND (i.number ILIKE ${search} OR i.buyer_name ILIKE ${search})`:sql``}
       ORDER BY i.created_at DESC,i.id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api + '/invoices', handle(cashierRoles, async (ctx) => {
    const { tx,actor } = ctx;
    const input = billingInputs.create.parse(ctx.req.body);
    const fingerprint = hashToken(JSON.stringify(input));
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30911,hashtext(${actor+':'+input.key}))`);
    const existing = await tx.db.execute<{ id:string; request_fingerprint:string }>(sql`SELECT id,request_fingerprint
      FROM priyopet_workspace.invoices WHERE created_by=${actor} AND request_key=${input.key}`);
    if (existing.rows[0]) {
      if (existing.rows[0].request_fingerprint !== fingerprint) throw Conflict('The draft key refers to different invoice details', 'WORKFLOW_CONFLICT');
      return { id:existing.rows[0].id };
    }
    const client = await first<{ name:string }>(tx,sql`SELECT name FROM priyopet_workspace.clients WHERE id=${input.clientId} AND archived_at IS NULL FOR SHARE`);
    if(input.visitId) await first(tx,sql`SELECT v.id FROM priyopet_workspace.visits v
      JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id
      WHERE v.id=${input.visitId} AND p.client_id=${input.clientId} AND v.finalized_at IS NOT NULL`,
      'Select a finalized visit for this client');
    const items: Array<{medicineId:string|null;serviceId:string|null;shopSkuId:string|null;label:string;sku:string;unit:string|null;
      unitMinor:bigint;quantity:number;prescriptionId?:string;position?:number}>=[];
    let effectiveVisit=input.visitId;
    let total = 0n;
    for (const item of input.lines) {
      if (item.kind === 'medicine'||item.kind==='prescribed') {
        let medicineId:string;
        if(item.kind==='prescribed'){
          if(!dispensingEnabled())throw Forbidden('Prescription dispensing is awaiting policy approval');
          const approved=await first<{medicine_id:string;visit_id:string}>(tx,sql`SELECT i.medicine_id,rx.visit_id
            FROM priyopet_workspace.prescription_items i JOIN priyopet_workspace.prescriptions rx ON rx.id=i.prescription_id
            JOIN priyopet_workspace.visits v ON v.id=rx.visit_id AND v.finalized_at IS NOT NULL
            JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id JOIN priyopet_workspace.pets p ON p.id=a.pet_id
            WHERE rx.id=${item.prescriptionId} AND i.position=${item.position} AND p.client_id=${input.clientId} AND p.archived_at IS NULL
              AND i.medicine_id IS NOT NULL AND rx.issued_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM
                priyopet_workspace.prescriptions n WHERE n.visit_id=rx.visit_id AND n.version>rx.version AND n.issued_at IS NOT NULL)
              AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.prescription_dispensing d WHERE d.prescription_id=rx.id AND d.prescription_position=i.position)`,
            'Select a current, unfilled prescription item for this client');
          if(effectiveVisit&&effectiveVisit!==approved.visit_id)throw BadRequest('Prescribed items must belong to the same visit as the invoice');
          effectiveVisit=approved.visit_id;
          medicineId=approved.medicine_id;
        } else medicineId=item.medicineId;
        const medicine = await first<{ name:string; sku:string; base_unit:string; selling_minor:string }>(tx,sql`
          SELECT name,sku,base_unit,selling_minor::text FROM priyopet_workspace.medicines WHERE id=${medicineId} AND archived_at IS NULL FOR SHARE`);
        items.push({ medicineId, serviceId:null, shopSkuId:null, label:medicine.name, sku:medicine.sku, unit:medicine.base_unit,
          unitMinor:BigInt(medicine.selling_minor), quantity:item.quantity,
          ...(item.kind==='prescribed'?{prescriptionId:item.prescriptionId,position:item.position}:{}) });
        total += BigInt(medicine.selling_minor) * BigInt(item.quantity);
      } else if(item.kind==='service') {
        const service=await first<{label:string;price:string;code:string}>(tx,sql`SELECT label,price_minor::text AS price,code
          FROM priyopet_workspace.service_catalogue WHERE id=${item.serviceId} AND active FOR SHARE`);
        items.push({medicineId:null,serviceId:item.serviceId,shopSkuId:null,label:service.label,sku:service.code,unit:null,unitMinor:BigInt(service.price),quantity:item.quantity});
        total+=BigInt(service.price)*BigInt(item.quantity);
      } else {
        const sku=await first<{id:string;label:string;price:string}>(tx,sql`
          SELECT s.id,p.name||coalesce(' · '||s.label,'') AS label,s.selling_minor::text AS price
          FROM priyopet_commerce.products p JOIN priyopet_commerce.skus s ON s.product_id=p.id
          WHERE p.public_id=${item.productId} AND s.variant_id IS NOT DISTINCT FROM ${item.variantId??null}
            AND s.enabled AND NOT s.retired AND p.enabled AND p.archived_at IS NULL AND (s.variant_id IS NOT NULL)=p.has_variants AND s.selling_minor IS NOT NULL
          FOR SHARE OF p,s`,'Shop SKU is unavailable');
        items.push({medicineId:null,serviceId:null,shopSkuId:sku.id,label:sku.label,sku:item.variantId??item.productId,unit:null,unitMinor:BigInt(sku.price),quantity:item.quantity});
        total+=BigInt(sku.price)*BigInt(item.quantity);
      }
    }
    if (total > 7036874417766399n) throw BadRequest('Invoice amount is too large');
    const invoice = await first<{ id:string }>(tx,sql`INSERT INTO priyopet_workspace.invoices
      (request_key,request_fingerprint,client_id,visit_id,buyer_name,subtotal_minor,discount_minor,total_minor,created_by)
      VALUES (${input.key},${fingerprint},${input.clientId},${effectiveVisit??null},${client.name},${total.toString()},0,${total.toString()},${actor}) RETURNING id`);
    const tuples = items.map((item,i) => sql`(${invoice.id},${i+1},${item.medicineId},${item.serviceId},${item.shopSkuId},${item.label},${item.sku},${item.unit},
      ${item.quantity},${item.unitMinor.toString()},0,${item.prescriptionId??null},${item.position??null})`);
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.invoice_lines(invoice_id,position,medicine_id,service_id,shop_sku_id,label,sku,unit,quantity,unit_minor,discount_minor,
      prescription_id,prescription_position)
      VALUES ${sql.join(tuples,sql`,`)}`);
    await auditWorkspace(ctx,'invoice.drafted','invoice',invoice.id);
    return invoice;
  },201));
  app.get(api+'/invoices/:id',handle(cashierRoles,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const invoice=await first(ctx.tx,sql`SELECT id,status,number,buyer_name,subtotal_minor::text,discount_minor::text,total_minor::text,revision
      FROM priyopet_workspace.invoices WHERE id=${id} ${ctx.role==='receptionist'?sql`AND created_by=${ctx.actor}`:sql``} FOR SHARE`);
    const lines=await ctx.tx.db.execute(sql`SELECT id,position,label,quantity,unit_minor::text,discount_minor::text
      FROM priyopet_workspace.invoice_lines WHERE invoice_id=${id} ORDER BY position`);
    return {invoice,lines:lines.rows};
  }));
  app.patch(api+'/invoices/:id/discount',handle(approvals,async(ctx)=>{
    requirePosting();
    if(process.env.PRIYOPET_SQL_DISCOUNT_POLICY_APPROVED!=='1') throw Forbidden('Discounts require an approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const data=billingInputs.discount.parse(ctx.req.body);
    const {tx}=ctx;
    const invoice=await first<{status:string;revision:number;discount_minor:string;subtotal_minor:string}>(tx,sql`SELECT status,revision,
      discount_minor::text,subtotal_minor::text FROM priyopet_workspace.invoices WHERE id=${id} FOR UPDATE`);
    if(invoice.status!=='draft'||invoice.revision!==data.revision)throw Conflict('The draft invoice has changed','WORKFLOW_CONFLICT');
    const line=await first<{gross:string;discount_minor:string}>(tx,sql`SELECT (quantity::numeric*unit_minor)::text AS gross,discount_minor::text
      FROM priyopet_workspace.invoice_lines WHERE id=${data.lineId} AND invoice_id=${id}`);
    if(data.discount>BigInt(line.gross))throw BadRequest('Line discount must not exceed its gross amount');
    const discount=BigInt(invoice.discount_minor)-BigInt(line.discount_minor)+data.discount;
    const limit=(await readOperatingPolicy(tx)).value.maximumDiscountBps;
    if(limit!==null&&discount>BigInt(invoice.discount_minor)&&discount*10000n>BigInt(invoice.subtotal_minor)*BigInt(limit))
      throw BadRequest('The discount exceeds the configured invoice limit');
    const total=BigInt(invoice.subtotal_minor)-discount;
    await tx.db.execute(sql`UPDATE priyopet_workspace.invoice_lines SET discount_minor=${data.discount.toString()} WHERE id=${data.lineId}`);
    await tx.db.execute(sql`UPDATE priyopet_workspace.invoices SET discount_minor=${discount.toString()},
      total_minor=${total.toString()},revision=revision+1 WHERE id=${id}`);
    await auditWorkspace(ctx,'invoice.discount_changed','invoice',id,{
      before:{lineId:data.lineId,lineDiscountMinor:line.discount_minor},after:{lineId:data.lineId,
        lineDiscountMinor:data.discount.toString(),reason:data.reason},
    });
    return {id,revision:invoice.revision+1,totalMinor:total.toString()};
  }));
  app.post(api + '/invoices/:id/issue', handle(cashierRoles, async (ctx) => {
    requirePosting();
    const input=billingInputs.issue.parse(ctx.req.body);
    const id = uuid.parse(ctx.req.params.id);
    const invoice = await first<{ status:string; number:string|null; revision:number;subtotal:string;discount:string }>(ctx.tx,sql`SELECT status,number,revision,
      subtotal_minor::text AS subtotal,discount_minor::text AS discount
      FROM priyopet_workspace.invoices WHERE id=${id} ${ctx.role==='receptionist'?sql`AND created_by=${ctx.actor}`:sql``} FOR UPDATE`);
    if (invoice.status === 'issued') return { id,number:invoice.number };
    if (invoice.status !== 'draft'||(input.revision??0)!==invoice.revision)
      throw Conflict('Review the current draft before issuing this invoice', 'WORKFLOW_CONFLICT');
    const {value:policy}=await readOperatingPolicy(ctx.tx);
    if(policy.maximumDiscountBps!==null&&BigInt(invoice.discount)*10000n>BigInt(invoice.subtotal)*BigInt(policy.maximumDiscountBps))
      throw Conflict('Review the draft discount under the current invoice policy','WORKFLOW_CONFLICT');
    const prescribed=await ctx.tx.db.execute<{id:string;prescription_id:string;prescription_position:number;quantity:number;visit_id:string}>(sql`
      SELECT l.id,l.prescription_id,l.prescription_position,l.quantity,rx.visit_id
      FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.prescriptions rx ON rx.id=l.prescription_id
      WHERE l.invoice_id=${id} ORDER BY rx.visit_id,rx.id,l.prescription_position`);
    if(prescribed.rows.length){
      if(!dispensingEnabled())throw Forbidden('Prescription dispensing is awaiting policy approval');
      await ctx.tx.db.execute(sql`SELECT id FROM priyopet_workspace.visits WHERE id=${prescribed.rows[0].visit_id} FOR UPDATE`);
      for(const line of prescribed.rows) {
        await first(ctx.tx,sql`SELECT rx.id FROM priyopet_workspace.prescriptions rx
          WHERE id=${line.prescription_id} AND rx.issued_at IS NOT NULL AND NOT EXISTS(
            SELECT 1 FROM priyopet_workspace.prescriptions n WHERE n.visit_id=rx.visit_id AND n.issued_at IS NOT NULL AND n.version>rx.version)`,
          'The prescription version is no longer current');
        const claim=await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.prescription_dispensing
          (prescription_id,prescription_position,invoice_line_id,units,recorded_by)
          VALUES(${line.prescription_id},${line.prescription_position},${line.id},${line.quantity},${ctx.actor})
          ON CONFLICT DO NOTHING RETURNING invoice_line_id`);
        if(!claim.rows.length)throw Conflict('This exact prescription item was already dispensed','WORKFLOW_CONFLICT');
        await auditWorkspace(ctx,'prescription.dispensed','invoice_line',line.id,{after:{units:line.quantity}});
      }
    }
    const stock = await ctx.tx.db.execute<{ id:string; medicine_id:string; quantity:number }>(sql`
      SELECT id,medicine_id,quantity FROM priyopet_workspace.invoice_lines WHERE invoice_id=${id} AND medicine_id IS NOT NULL
      ORDER BY medicine_id,position`);
    if (stock.rows.length && process.env.PRIYOPET_SQL_STOCK_POSTING_APPROVED !== '1') throw Forbidden('Inventory posting is awaiting policy approval');
    await deductShop(ctx,id);
    for (const item of stock.rows) await deductFefo(ctx,item);
    const number = await first<{ number:string }>(ctx.tx,sql`INSERT INTO priyopet_workspace.invoice_counters AS c(business_day,last_number)
      VALUES ((now() AT TIME ZONE 'Asia/Dhaka')::date,1) ON CONFLICT (business_day) DO UPDATE SET last_number=c.last_number+1
      RETURNING ${policy.invoicePrefix} || '-' || to_char(business_day,'YYYYMMDD') || '-' || last_number AS number`);
    const clinic=await snapshotDocumentBranding(ctx.tx,documentLogo);
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.invoices SET status='issued',number=${number.number},issued_at=now(),
      clinic_profile=${JSON.stringify(clinic)}::jsonb WHERE id=${id}`);
    await issueVerification(ctx.tx,'invoice',id);
    if(process.env.PRIYOPET_SQL_COMMISSION_BASIS==='issued_service_net') {
      await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.commission_entries(line_id,rate_id,basis_points,basis_minor,amount_minor)
        SELECT l.id,rate.id,rate.basis_points,net.amount,round(net.amount::numeric*rate.basis_points/10000)::bigint
        FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
        JOIN priyopet_workspace.service_catalogue c ON c.id=l.service_id JOIN priyopet_workspace.visits v ON v.id=i.visit_id
        CROSS JOIN LATERAL (SELECT l.quantity*l.unit_minor-l.discount_minor AS amount) net
        JOIN LATERAL (SELECT r.id,r.basis_points FROM priyopet_workspace.commission_rates r
          WHERE r.doctor_id=v.doctor_id AND r.service_code=c.code AND r.effective_on<=(i.issued_at AT TIME ZONE 'Asia/Dhaka')::date
          ORDER BY r.effective_on DESC LIMIT 1) rate ON true
        WHERE i.id=${id}`);
    }
    await auditWorkspace(ctx,'invoice.issued','invoice',id);
    return { id,number:number.number };
  }));
  async function readInvoice(ctx:ActionContext,id:string) {
    return first<{number:string;buyer_name:string;total_minor:string;subtotal_minor:string;discount_minor:string;client_id:string;issued_at:string|Date;clinic_profile:unknown}>(ctx.tx,sql`
      SELECT number,buyer_name,total_minor::text,subtotal_minor::text,discount_minor::text,client_id,issued_at,clinic_profile FROM priyopet_workspace.invoices
      WHERE id=${id} AND status='issued' ${ctx.role==='receptionist'?sql`AND created_by=${ctx.actor}`:sql``}`);
  }
  async function renderInvoice(ctx:ActionContext,id:string,row:Awaited<ReturnType<typeof readInvoice>>,format:'a4'|'thermal') {
    const items = await ctx.tx.db.execute<{ label:string; quantity:number; unit_minor:string; discount_minor:string }>(sql`
      SELECT label,quantity,unit_minor::text,discount_minor::text FROM priyopet_workspace.invoice_lines WHERE invoice_id=${id} ORDER BY position`);
    const paid = await first<{ amount:string }>(ctx.tx,sql`SELECT coalesce(sum(amount_minor),0)::text AS amount
      FROM priyopet_workspace.receipts WHERE invoice_id=${id}`);
    const issued=formatDhakaTimestamp(row.issued_at,'en-BD');
    const balance=BigInt(row.total_minor)-BigInt(paid.amount);
    return workspacePdf('চালান / Invoice '+row.number,[
      'অভিভাবক / Client: '+row.buyer_name,
      'ইস্যুর তারিখ / Issued: '+issued,
      ...items.rows.flatMap((line,index)=>{
        const net=BigInt(line.unit_minor)*BigInt(line.quantity)-BigInt(line.discount_minor);
        return [(index+1)+'. '+line.label,
          line.quantity+' × '+asBDT(line.unit_minor)+' · মোট / Line total: '+asBDT(net.toString()),
          ...(BigInt(line.discount_minor)>0n?['ছাড় / Discount: '+asBDT(line.discount_minor)]:[])];
      }),
      'উপমোট / Subtotal: '+asBDT(row.subtotal_minor),
      'মোট ছাড় / Discount: '+asBDT(row.discount_minor),
      'মোট / Total: '+asBDT(row.total_minor),
      'নথিভুক্ত জমা / Recorded receipts: '+asBDT(paid.amount),
      'বকেয়া / Outstanding: '+asBDT((balance>0n?balance:0n).toString()),
    ],format,await verificationForDocument(ctx.tx,'invoice',id),row.clinic_profile?documentBranding.parse(row.clinic_profile):undefined);
  }
  app.get(api + '/invoices/:id/pdf', handle(cashierRoles, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    const {format} = billingInputs.invoiceFormat.parse(ctx.req.query);
    const row=await readInvoice(ctx,id);
    ctx.res.set({ 'Content-Type':'application/pdf', 'Content-Disposition':'attachment; filename="' + row.number + '.pdf"' });
    await auditWorkspace(ctx,'invoice.downloaded','invoice',id);
    return renderInvoice(ctx,id,row,format);
  }));
  app.post(api+'/invoices/:id/delivery',handle(cashierRoles,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=documentDeliveryInput.parse(ctx.req.body);
    const row=await readInvoice(ctx,id);
    return enqueuePrivateDocument(ctx,'invoice',id,row.client_id,data,()=>renderInvoice(ctx,id,row,'a4'));
  },202));

  app.get(api + '/invoices/:id/receipts', handle(cashierRoles, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    await first(ctx.tx,sql`SELECT id FROM priyopet_workspace.invoices WHERE id=${id}
      ${ctx.role==='receptionist'?sql`AND created_by=${ctx.actor}`:sql``}`);
    return (await ctx.tx.db.execute(sql`SELECT id,tender,amount_minor::text,recorded_at FROM priyopet_workspace.receipts
      WHERE invoice_id=${id} ORDER BY recorded_at,id`)).rows;
  }));
  app.post(api + '/invoices/:id/receipts', handle(cashierRoles, async (ctx) => {
    requirePosting();
    const id = uuid.parse(ctx.req.params.id);
    const data=receiptInput.parse(ctx.req.body);
    if ((data.tender === 'cash') === Boolean(data.reference)) throw BadRequest('Enter a reference for a non-cash receipt');
    const {tx,actor} = ctx;
    const invoice = await first<{ status:string; total_minor:string }>(tx,sql`SELECT status,total_minor::text
      FROM priyopet_workspace.invoices WHERE id=${id} ${ctx.role==='receptionist'?sql`AND created_by=${actor}`:sql``} FOR UPDATE`);
    if (invoice.status!=='issued') throw Conflict('Payment can only be recorded for an issued invoice', 'WORKFLOW_CONFLICT');
    const ref = data.reference?.trim().toUpperCase() ?? null;
    const results = await tx.db.execute<{ id:string; invoice_id:string; tender:string; amount_minor:string; cashier:string; external_reference:string|null }>(sql`
      SELECT id,invoice_id,tender,amount_minor::text,cashier,external_reference FROM priyopet_workspace.receipts WHERE request_key=${data.key}`);
    const prior = results.rows[0];
    if (prior) {
      if (prior.invoice_id!==id || prior.amount_minor!==data.amount.toString() || prior.tender!==data.tender ||
        prior.external_reference!==ref || prior.cashier!==actor) throw Conflict('The receipt key refers to different details', 'WORKFLOW_CONFLICT');
      return { id:prior.id };
    }
    const paid = await first<{ amount:string }>(tx,sql`SELECT coalesce(sum(amount_minor),0)::text AS amount FROM priyopet_workspace.receipts WHERE invoice_id=${id}`);
    if (BigInt(paid.amount)+data.amount > BigInt(invoice.total_minor)) throw Conflict('The payment exceeds the outstanding amount', 'WORKFLOW_CONFLICT');
    const session = data.tender==='cash' ? await drawer(ctx) : null;
    const row = await first<{ id:string }>(tx,sql`INSERT INTO priyopet_workspace.receipts(request_key,invoice_id,tender,external_reference,amount_minor,cashier,drawer_id)
      VALUES (${data.key},${id},${data.tender},${ref},${data.amount.toString()},${actor},${session?.id ?? null}) RETURNING id`);
    await auditWorkspace(ctx,'receipt.recorded','receipt',row.id);
    return row;
  },201));

  app.get(api + '/refunds', handle(approvals, async ({tx,req}) => {
    const p = pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT r.id,r.receipt_id,r.requested_minor::text,r.reason,r.requested_at,d.approved,d.detail,
      a.authorized_at,CASE WHEN d.approved THEN 'settled' WHEN d.approved=false THEN 'declined'
        WHEN a.authorized_at IS NOT NULL THEN 'authorized' ELSE 'requested' END AS status
      FROM priyopet_workspace.refund_requests r LEFT JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id
      LEFT JOIN priyopet_workspace.refund_authorizations a ON a.request_id=r.id
      ORDER BY r.requested_at DESC,r.id LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`)).rows;
  }));
  app.get(api+'/product-returns/:id/refund-options',handle(approvals,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    return (await ctx.tx.db.execute(sql`SELECT d.request_id AS id,r.requested_minor::text,r.reason,
      (r.requested_minor-coalesce((SELECT sum(x.amount_minor) FROM priyopet_workspace.product_refund_allocations x
       WHERE x.settlement_id=d.request_id),0))::text AS available_minor
      FROM priyopet_workspace.product_returns b JOIN priyopet_workspace.invoice_lines l ON l.id=b.line_id
      JOIN priyopet_workspace.receipts p ON p.invoice_id=l.invoice_id
      JOIN priyopet_workspace.refund_requests r ON r.receipt_id=p.id JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id
      WHERE b.id=${id} AND d.approved ORDER BY d.decided_at DESC,d.request_id`)).rows;
  }));
  app.post(api+'/product-returns/:id/refund-allocation',handle(approvals,async(ctx)=>{
    requirePosting();
    if(process.env.PRIYOPET_SQL_REFUND_ALLOCATION_APPROVED!=='1')throw Forbidden('Product refund allocation requires an approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const data=billingInputs.refundAllocation.parse(ctx.req.body);
    const {tx,actor}=ctx;
    const paid=await first<{invoice_id:string;requested_minor:string}>(tx,sql`SELECT p.invoice_id,r.requested_minor::text
      FROM priyopet_workspace.refund_requests r JOIN priyopet_workspace.receipts p ON p.id=r.receipt_id
      JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id AND d.approved WHERE r.id=${data.settlementId}
      FOR UPDATE OF r`);
    const line=await first<{line_id:string;intake_by:string;gross_limit:string;net_line:string}>(tx,sql`SELECT l.id AS line_id,b.intake_by,
      (b.units::numeric*l.unit_minor)::text AS gross_limit,(l.quantity::numeric*l.unit_minor-l.discount_minor)::text AS net_line
      FROM priyopet_workspace.product_returns b JOIN priyopet_workspace.invoice_lines l ON l.id=b.line_id
      WHERE b.id=${id} AND l.invoice_id=${paid.invoice_id} FOR UPDATE OF b,l`,
      'The return and settled refund must reference the same invoice');
    if(line.intake_by===actor)throw Forbidden('Use a distinct operator to allocate the settled refund');
    const prior=await tx.db.execute<{amount_minor:string;settlement_id:string;reason:string}>(sql`SELECT amount_minor::text,settlement_id,reason
      FROM priyopet_workspace.product_refund_allocations WHERE return_id=${id}`);
    if(prior.rows[0]){
      const existing=prior.rows[0];
      if(existing.settlement_id===data.settlementId&&existing.amount_minor===data.amount.toString()&&existing.reason===data.reason)return {id};
      throw Conflict('An allocation already exists for this return','WORKFLOW_CONFLICT');
    }
    const totals=await first<{allocated_payment:string;allocated_line:string}>(tx,sql`SELECT
      coalesce(sum(a.amount_minor) FILTER(WHERE a.settlement_id=${data.settlementId}),0)::text AS allocated_payment,
      coalesce(sum(a.amount_minor) FILTER(WHERE b.line_id=${line.line_id}),0)::text AS allocated_line
      FROM priyopet_workspace.product_refund_allocations a JOIN priyopet_workspace.product_returns b ON b.id=a.return_id
      WHERE a.settlement_id=${data.settlementId} OR b.line_id=${line.line_id}`);
    if(data.amount>BigInt(line.gross_limit)||BigInt(totals.allocated_payment)+data.amount>BigInt(paid.requested_minor)||
      BigInt(totals.allocated_line)+data.amount>BigInt(line.net_line))
      throw Conflict('Allocation exceeds the returned product, line total or settled payment','WORKFLOW_CONFLICT');
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.product_refund_allocations(return_id,settlement_id,amount_minor,allocated_by,reason)
      VALUES(${id},${data.settlementId},${data.amount.toString()},${actor},${data.reason})`);
    await auditWorkspace(ctx,'refund.allocated_to_return','product_return',id);
    return {id};
  },201));
  app.post(api + '/refunds', handle(approvals, async (ctx) => {
    const data = billingInputs.refund.parse(ctx.req.body);
    const maximum=(await readOperatingPolicy(ctx.tx)).value.maximumRefundMinor;
    if(maximum!==null&&data.amount>BigInt(maximum))throw BadRequest('Refund exceeds the configured request limit');
    const receipt = await first<{ amount_minor:string }>(ctx.tx,sql`SELECT amount_minor::text FROM priyopet_workspace.receipts WHERE id=${data.receiptId}`);
    if (data.amount > BigInt(receipt.amount_minor)) throw BadRequest('Refund exceeds the original payment');
    const row = await first<{ id:string }>(ctx.tx,sql`INSERT INTO priyopet_workspace.refund_requests(receipt_id,requested_minor,reason,requested_by)
      VALUES (${data.receiptId},${data.amount.toString()},${data.reason},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'refund.requested','refund',row.id);
    return row;
  },201));
  app.post(api + '/refunds/:id/authorize', handle(approvals, async (ctx) => {
    requirePosting();
    if (process.env.PRIYOPET_SQL_REFUND_POLICY_APPROVED !== '1') throw Forbidden('Refund approval requires an approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const {detail}=billingInputs.authorizeRefund.parse(ctx.req.body);
    const {tx,actor}=ctx;
    const refund=await first<{requested_by:string;receipt_id:string;requested_minor:string}>(tx,sql`
      SELECT requested_by,receipt_id,requested_minor::text FROM priyopet_workspace.refund_requests WHERE id=${id} FOR UPDATE`);
    if(refund.requested_by===actor) throw Forbidden('A different operator must authorize the refund');
    const payment=await first<{ amount_minor:string }>(tx,sql`SELECT amount_minor::text FROM priyopet_workspace.receipts
      WHERE id=${refund.receipt_id} FOR UPDATE`);
    const prior=await first<{decided:boolean;authorized:boolean;reserved:string}>(tx,sql`SELECT
      EXISTS(SELECT 1 FROM priyopet_workspace.refund_decisions WHERE request_id=${id}) AS decided,
      EXISTS(SELECT 1 FROM priyopet_workspace.refund_authorizations WHERE request_id=${id}) AS authorized,
      coalesce((SELECT sum(r.requested_minor) FROM priyopet_workspace.refund_requests r
        LEFT JOIN priyopet_workspace.refund_authorizations a ON a.request_id=r.id
        LEFT JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id
        WHERE r.receipt_id=${refund.receipt_id} AND r.id<>${id}
          AND (d.approved OR (d.request_id IS NULL AND a.request_id IS NOT NULL))),0)::text AS reserved`);
    if(prior.decided) throw Conflict('A final decision already exists', 'WORKFLOW_CONFLICT');
    if(prior.authorized) return { id,authorized:true };
    const maximum=(await readOperatingPolicy(tx)).value.maximumRefundMinor;
    if(maximum!==null&&BigInt(refund.requested_minor)>BigInt(maximum))throw Conflict('Refund exceeds the current authorization limit','WORKFLOW_CONFLICT');
    if(BigInt(prior.reserved)+BigInt(refund.requested_minor)>BigInt(payment.amount_minor))
      throw Conflict('Authorized and completed refunds exceed the original payment', 'WORKFLOW_CONFLICT');
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.refund_authorizations(request_id,authorized_by,detail) VALUES(${id},${actor},${detail})`);
    await auditWorkspace(ctx,'refund.authorized','refund',id);
    return { id,authorized:true };
  }));
  app.post(api + '/refunds/:id/decision', handle(approvals, async (ctx) => {
    requirePosting();
    if (process.env.PRIYOPET_SQL_REFUND_POLICY_APPROVED !== '1') throw Forbidden('Refund posting requires a separately approved policy');
    const id = uuid.parse(ctx.req.params.id);
    const input = billingInputs.decideRefund.parse(ctx.req.body);
    if (input.approved !== Boolean(input.proof)) throw BadRequest('An approved refund needs evidence of external disposition');
    const {tx,actor}=ctx;
    const refund = await first<{ requested_by:string; receipt_id:string; requested_minor:string }>(tx,sql`
      SELECT requested_by,receipt_id,requested_minor::text FROM priyopet_workspace.refund_requests WHERE id=${id} FOR UPDATE`);
    if (refund.requested_by === actor) throw Forbidden('A different operator must record the decision');
    const payment = await first<{ tender:string; amount_minor:string }>(tx,sql`
      SELECT tender,amount_minor::text FROM priyopet_workspace.receipts WHERE id=${refund.receipt_id} FOR UPDATE`);
    const already = await tx.db.execute(sql`SELECT request_id FROM priyopet_workspace.refund_decisions WHERE request_id=${id}`);
    if (already.rows.length) throw Conflict('A decision already exists', 'WORKFLOW_CONFLICT');
    if(input.approved) await first(tx,sql`SELECT request_id FROM priyopet_workspace.refund_authorizations WHERE request_id=${id}`,
      'Authorize the refund before recording settlement');
    const total = await first<{ returned:string }>(tx,sql`SELECT coalesce(sum(r.requested_minor),0)::text AS returned
      FROM priyopet_workspace.refund_requests r JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id AND d.approved
      WHERE r.receipt_id=${refund.receipt_id}`);
    if (input.approved && BigInt(total.returned)+BigInt(refund.requested_minor)>BigInt(payment.amount_minor))
      throw Conflict('Refunds exceed the original payment', 'WORKFLOW_CONFLICT');
    const session = input.approved && payment.tender==='cash' ? await drawer(ctx) : null;
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.refund_decisions(request_id,approver,approved,detail,refund_proof,drawer_id)
      VALUES (${id},${actor},${input.approved},${input.detail},${input.proof ?? null},${session?.id ?? null})`);
    await auditWorkspace(ctx,input.approved?'refund.settled':'refund.declined','refund',id);
    return { id,approved:input.approved };
  }));
  app.get(api + '/cash',handle(cashierRoles,async ({tx,actor}) => (await tx.db.execute(sql`
    SELECT id,business_day,opening_minor::text,expected_minor::text,counted_minor::text,(counted_minor-expected_minor)::text AS variance_minor,opened_at,closed_at
    FROM priyopet_workspace.cash_sessions WHERE cashier=${actor} ORDER BY opened_at DESC LIMIT 25`)).rows));
  app.post(api + '/cash',handle(cashierRoles,async (ctx) => {
    requirePosting();
    if (process.env.PRIYOPET_SQL_CASH_POLICY_APPROVED !== '1') throw Forbidden('Cash closing policy is awaiting approval');
    const {opening}=billingInputs.openCash.parse(ctx.req.body);
    const row=await first<{id:string}>(ctx.tx,sql`INSERT INTO priyopet_workspace.cash_sessions(cashier,business_day,opening_minor)
      VALUES (${ctx.actor},(now() AT TIME ZONE 'Asia/Dhaka')::date,${opening.toString()}) RETURNING id`);
    await auditWorkspace(ctx,'drawer.opened','drawer',row.id);
    return row;
  },201));
  app.get(api+'/cash/adjustments',handle(cashierRoles,async({tx,req,actor,role})=>{
    const page=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT x.id,x.drawer_id,x.delta_minor::text,x.reason,x.created_at,c.business_day,
      CASE WHEN d.approved THEN 'authorized' WHEN d.approved=false THEN 'declined' ELSE 'requested' END AS status
      FROM priyopet_workspace.cash_adjustments x JOIN priyopet_workspace.cash_sessions c ON c.id=x.drawer_id
      LEFT JOIN priyopet_workspace.cash_adjustment_decisions d ON d.request_id=x.id
      ${role==='receptionist'?sql`WHERE c.cashier=${actor}`:sql``}
      ORDER BY x.created_at DESC,x.id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api+'/cash/adjustments',handle(cashierRoles,async(ctx)=>{
    requirePosting();
    if(process.env.PRIYOPET_SQL_CASH_POLICY_APPROVED!=='1'||process.env.PRIYOPET_SQL_CASH_ADJUSTMENT_APPROVED!=='1')
      throw Forbidden('Cash movements require an approved policy');
    const input=billingInputs.adjustCash.parse(ctx.req.body);
    const active=await drawer(ctx);
    const delta=(input.direction==='in'?input.amount:-input.amount).toString();
    const insert=await ctx.tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.cash_adjustments
      (request_key,drawer_id,delta_minor,requested_by,reason)
      VALUES(${input.key},${active.id},${delta},${ctx.actor},${input.reason})
      ON CONFLICT(request_key) DO NOTHING RETURNING id`);
    if(insert.rows[0]){
      await auditWorkspace(ctx,'drawer.adjustment_requested','cash_adjustment',insert.rows[0].id);
      return insert.rows[0];
    }
    return first(ctx.tx,sql`SELECT id FROM priyopet_workspace.cash_adjustments WHERE request_key=${input.key}
      AND drawer_id=${active.id} AND requested_by=${ctx.actor} AND delta_minor=${delta} AND reason=${input.reason}`,
      'The adjustment key already refers to a different request');
  },201));
  app.post(api+'/cash/adjustments/:id/decision',handle(approvals,async(ctx)=>{
    requirePosting();
    if(process.env.PRIYOPET_SQL_CASH_POLICY_APPROVED!=='1'||process.env.PRIYOPET_SQL_CASH_ADJUSTMENT_APPROVED!=='1')
      throw Forbidden('Cash movements require an approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const input=billingInputs.decideCashAdjustment.parse(ctx.req.body);
    const prior=await first<{requested_by:string;closed_at:Date|null}>(ctx.tx,sql`SELECT x.requested_by,c.closed_at
      FROM priyopet_workspace.cash_adjustments x JOIN priyopet_workspace.cash_sessions c ON c.id=x.drawer_id
      WHERE x.id=${id} FOR UPDATE OF c`);
    if(prior.requested_by===ctx.actor)throw Forbidden('Use a distinct cash movement reviewer');
    if(prior.closed_at)throw Conflict('The drawer is already closed','WORKFLOW_CONFLICT');
    const insert=await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.cash_adjustment_decisions(request_id,approved,decided_by,reason)
      VALUES(${id},${input.approved},${ctx.actor},${input.reason}) ON CONFLICT DO NOTHING RETURNING request_id`);
    if(!insert.rows.length)throw Conflict('A decision was already recorded','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'drawer.adjustment_decided','cash_adjustment',id,{after:{approved:input.approved}});
    return {id,approved:input.approved};
  }));
  app.post(api+'/cash/:id/close',handle(cashierRoles,async (ctx) => {
    requirePosting();
    if (process.env.PRIYOPET_SQL_CASH_POLICY_APPROVED !== '1') throw Forbidden('Cash closing policy is awaiting approval');
    const id=uuid.parse(ctx.req.params.id);
    const data=billingInputs.closeCash.parse(ctx.req.body);
    const {tx,actor}=ctx;
    const session=await first<{ opening_minor:string; closed_at:Date|null }>(tx,sql`SELECT opening_minor::text,closed_at
      FROM priyopet_workspace.cash_sessions WHERE id=${id} AND cashier=${actor} FOR UPDATE`);
    if(session.closed_at) throw Conflict('Drawer is already closed', 'WORKFLOW_CONFLICT');
    const funds=await first<{paid:string; refunded:string;adjusted:string;pending:boolean}>(tx,sql`SELECT
       (SELECT coalesce(sum(amount_minor),0)::text FROM priyopet_workspace.receipts WHERE drawer_id=${id}) AS paid,
       (SELECT coalesce(sum(r.requested_minor),0)::text FROM priyopet_workspace.refund_requests r
        JOIN priyopet_workspace.refund_decisions d ON d.request_id=r.id AND d.approved WHERE d.drawer_id=${id}) AS refunded,
       (SELECT coalesce(sum(x.delta_minor),0)::text FROM priyopet_workspace.cash_adjustments x
        JOIN priyopet_workspace.cash_adjustment_decisions d ON d.request_id=x.id AND d.approved WHERE x.drawer_id=${id}) AS adjusted,
       EXISTS(SELECT 1 FROM priyopet_workspace.cash_adjustments x LEFT JOIN priyopet_workspace.cash_adjustment_decisions d ON d.request_id=x.id
        WHERE x.drawer_id=${id} AND d.request_id IS NULL) AS pending`);
    if(funds.pending)throw Conflict('Review outstanding cash movements before closing this drawer','WORKFLOW_CONFLICT');
    const expected=BigInt(session.opening_minor)+BigInt(funds.paid)-BigInt(funds.refunded)+BigInt(funds.adjusted);
    await tx.db.execute(sql`UPDATE priyopet_workspace.cash_sessions SET expected_minor=${expected.toString()},counted_minor=${data.counted.toString()},
      close_note=${data.note},closed_at=now() WHERE id=${id}`);
    await auditWorkspace(ctx,'drawer.closed','drawer',id);
    return { id,expected:expected.toString(),counted:data.counted.toString(),variance:(data.counted-expected).toString() };
  }));
}

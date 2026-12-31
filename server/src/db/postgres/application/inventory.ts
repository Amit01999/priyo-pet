import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { hashToken } from '../../../utils/tokens.js';
import { calendarDate } from '../../../validators/primitives.js';
import { poisha, escapeLike } from '../commerce/repository.js';
import { auditWorkspace, clinicians, first, label, operational, pagination, type ActionContext, type WorkspaceHandler, uuid } from './workspaceSupport.js';
import { lockSharedMedicine } from './stockReconciliation.js';

export const money = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/).transform(poisha);
const qty = z.number().int().positive().max(2147483647);
const purchaseLine = z.object({ medicineId:uuid, lot:label, expiresOn:calendarDate, purchaseUnit:label,
  unitsPerPurchase:qty, packages:qty, unitBaseCost:money }).strict();
const permitted = () => process.env.PRIYOPET_SQL_STOCK_POSTING_APPROVED === '1';
const medicineInput=z.object({name:label,sku:label,barcode:label.optional(),generic:label.optional(),strength:label.optional(),
  category:label.optional(),type:label.optional(),unit:label,price:money,lowUnits:z.number().int().min(0).max(2_147_483_647).default(0)}).strict();
const supplierInput=z.object({name:label,phone:label.optional(),address:z.string().trim().max(400).default('')}).strict();
const revision=z.number().int().nonnegative();
export const inventoryInputs={
  medicine:medicineInput,
  editMedicine:medicineInput.omit({sku:true,unit:true}).extend({revision}),
  suppliers:pagination.extend({state:z.enum(['active','archived']).default('active')}),
  supplier:supplierInput,
  editSupplier:supplierInput.extend({revision}),
  supplierLifecycle:z.object({archived:z.boolean(),revision,reason:label}).strict(),
  purchase:z.object({supplierId:uuid,reference:label,purchasedOn:calendarDate,lines:z.array(purchaseLine).min(1).max(100)}).strict(),
  release:z.object({inspected:z.literal(true)}).strict(),
  adjust:z.object({key:uuid,units:z.number().int().min(-2147483647).max(2147483647).refine(n=>n!==0),reason:label}).strict(),
};

export async function deductFefo(ctx: ActionContext, line: { id:string; medicine_id:string; quantity:number }) {
  const { tx,actor } = ctx;
  await lockSharedMedicine(tx,line.medicine_id);
  const result = await tx.db.execute<{ id:string; on_hand:number; cost_minor:string }>(sql`
    SELECT id,on_hand,cost_minor::text FROM priyopet_workspace.stock_lots
    WHERE medicine_id=${line.medicine_id} AND state='sellable' AND on_hand>0
       AND expires_on > (now() AT TIME ZONE 'Asia/Dhaka')::date
    ORDER BY expires_on,id FOR UPDATE`);
  let remaining = line.quantity;
  for (const lot of result.rows) {
    const units = Math.min(remaining,lot.on_hand);
    await tx.db.execute(sql`UPDATE priyopet_workspace.stock_lots SET on_hand=on_hand-${units} WHERE id=${lot.id}`);
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.invoice_allocations(line_id,lot_id,units,cost_minor)
      VALUES (${line.id},${lot.id},${units},${lot.cost_minor})`);
    await tx.db.execute(sql`INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
      VALUES (${lot.id},${line.id + ':' + lot.id},${-units},'sale',${lot.cost_minor},${actor},'Invoice issue')`);
    remaining -= units;
    if (!remaining) break;
  }
  if (remaining) throw Conflict('Insufficient eligible stock to issue the invoice', 'WORKFLOW_CONFLICT');
}

export function mountInventory(app: Express, api: string, handle: WorkspaceHandler) {
  const managers = operational;
  app.get(api + '/medicines', handle([...managers,...clinicians,'receptionist'], async ({tx,req}) => {
    const page = pagination.parse(req.query);
    const search = page.search ? escapeLike(page.search) : '%';
    const rows = await tx.db.execute(sql`SELECT m.id,m.sku,m.barcode,m.name,m.generic_name,m.strength,m.base_unit,m.selling_minor::text,m.low_units,
      m.catalogue_category,m.item_type,m.revision,m.online_policy,
      EXISTS(SELECT 1 FROM priyopet_workspace.stock_links x WHERE x.medicine_id=m.id) AS linked,
      coalesce(SUM(l.on_hand) FILTER (WHERE l.state='sellable' AND l.expires_on > (now() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS available
      FROM priyopet_workspace.medicines m LEFT JOIN priyopet_workspace.stock_lots l ON l.medicine_id=m.id
      WHERE m.archived_at IS NULL AND (m.name ILIKE ${search} OR m.generic_name ILIKE ${search} OR m.sku ILIKE ${search}
        OR m.barcode ILIKE ${search} OR m.catalogue_category ILIKE ${search} OR m.item_type ILIKE ${search})
      GROUP BY m.id ORDER BY m.name,m.id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`);
    return rows.rows;
  }));
  app.post(api + '/medicines', handle(managers, async (ctx) => {
    const item = inventoryInputs.medicine.parse(ctx.req.body);
    const saved = await first<{ id:string }>(ctx.tx, sql`
      INSERT INTO priyopet_workspace.medicines(name,sku,barcode,generic_name,strength,base_unit,selling_minor,low_units,catalogue_category,item_type)
      VALUES (${item.name},${item.sku.toUpperCase()},${item.barcode ?? null},${item.generic ?? null},${item.strength ?? null},
        ${item.unit},${item.price.toString()},${item.lowUnits},${item.category??null},${item.type??null}) RETURNING id`);
    await auditWorkspace(ctx,'medicine.created','medicine',saved.id);
    return saved;
  },201));
  app.patch(api+'/medicines/:id/online',handle(['admin','superadmin'],async ctx=>{
    const id=uuid.parse(ctx.req.params.id);
    const input=z.object({policy:z.enum(['hidden','prescription','approved']),revision:z.number().int().nonnegative()}).strict().parse(ctx.req.body);
    await lockSharedMedicine(ctx.tx,id);
    const item=await first<{online_policy:string}>(ctx.tx,sql`SELECT online_policy FROM priyopet_workspace.medicines WHERE id=${id} FOR UPDATE`);
    const result=await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.medicines SET online_policy=${input.policy},revision=revision+1
      WHERE id=${id} AND archived_at IS NULL AND revision=${input.revision}
      AND (${input.policy}<>'approved' OR (online_policy<>'prescription' AND EXISTS(
        SELECT 1 FROM priyopet_workspace.stock_links WHERE medicine_id=${id}))) RETURNING id`);
    if(!result.rows.length)throw Conflict('Review prescription status, SKU link and current revision first','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'medicine.online_policy','medicine',id,{before:{policy:item.online_policy},after:{policy:input.policy}});
    return {id};
  }));
  app.patch(api+'/medicines/:id',handle(managers,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const {tx}=ctx;
    const item=inventoryInputs.editMedicine.parse(ctx.req.body);
    await lockSharedMedicine(tx,id);
    const updated=await tx.db.execute(sql`UPDATE priyopet_workspace.medicines SET name=${item.name},barcode=${item.barcode??null},
      generic_name=${item.generic??null},strength=${item.strength??null},selling_minor=${item.price.toString()},low_units=${item.lowUnits},
      catalogue_category=${item.category??null},item_type=${item.type??null},
      online_policy=CASE WHEN online_policy='approved' THEN 'hidden' ELSE online_policy END,revision=revision+1
      WHERE id=${id} AND revision=${item.revision} AND archived_at IS NULL RETURNING revision`);
    if(!updated.rows.length) throw Conflict('The medicine has changed or is unavailable','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'medicine.updated','medicine',id);
    return {id,...updated.rows[0]};
  }));
  app.delete(api+'/medicines/:id',handle(managers,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const {tx}=ctx;
    await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${id} AND archived_at IS NULL FOR UPDATE`);
    const dependencies=await first<{active:boolean}>(tx,sql`SELECT EXISTS(
      SELECT 1 FROM priyopet_workspace.stock_lots WHERE medicine_id=${id} AND on_hand>0
      UNION ALL SELECT 1 FROM priyopet_workspace.stock_links WHERE medicine_id=${id}
      UNION ALL SELECT 1 FROM priyopet_workspace.invoice_lines l JOIN priyopet_workspace.invoices i ON i.id=l.invoice_id
        WHERE l.medicine_id=${id} AND i.status='draft') AS active`);
    if(dependencies.active) throw Conflict('Resolve stock, active invoices and shared links before archiving','WORKFLOW_CONFLICT');
    await tx.db.execute(sql`UPDATE priyopet_workspace.medicines SET archived_at=now(),revision=revision+1 WHERE id=${id}`);
    await auditWorkspace(ctx,'medicine.archived','medicine',id);
    return {id};
  }));
  app.get(api + '/suppliers', handle(managers, async ({tx,req}) => {
    const page=inventoryInputs.suppliers.parse(req.query);
    return (await tx.db.execute(sql`SELECT id,name,phone,address,revision,archived_at FROM priyopet_workspace.suppliers
      WHERE (archived_at IS NULL)=${page.state==='active'} AND name ILIKE ${page.search ? escapeLike(page.search) : '%'}
      ORDER BY name,id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api+'/suppliers/:id/lifecycle',handle(managers,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const data=inventoryInputs.supplierLifecycle.parse(ctx.req.body);
    const {tx}=ctx;
    const row=await first<{revision:number;archived_at:Date|null}>(tx,sql`SELECT revision,archived_at FROM priyopet_workspace.suppliers
      WHERE id=${id} FOR UPDATE`);
    if(row.revision!==data.revision)throw Conflict('The supplier has changed','WORKFLOW_CONFLICT');
    if(Boolean(row.archived_at)===data.archived)return {id,revision:row.revision};
    await tx.db.execute(sql`UPDATE priyopet_workspace.suppliers SET
      archived_at=CASE WHEN ${data.archived} THEN now() ELSE NULL END,revision=revision+1 WHERE id=${id}`);
    await auditWorkspace(ctx,'supplier.lifecycle','supplier',id,{before:{archived:Boolean(row.archived_at)},after:{archived:data.archived,reason:data.reason}});
    return {id,revision:row.revision+1};
  }));
  app.post(api + '/suppliers', handle(managers, async (ctx) => {
    const item = inventoryInputs.supplier.parse(ctx.req.body);
    const row = await first<{ id:string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.suppliers(name,phone,address)
      VALUES (${item.name},${item.phone ?? null},${item.address}) RETURNING id`);
    await auditWorkspace(ctx,'supplier.created','supplier',row.id);
    return row;
  },201));
  app.patch(api+'/suppliers/:id',handle(managers,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const item=inventoryInputs.editSupplier.parse(ctx.req.body);
    const update=await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.suppliers SET name=${item.name},phone=${item.phone??null},
      address=${item.address},revision=revision+1 WHERE id=${id} AND revision=${item.revision} AND archived_at IS NULL RETURNING revision`);
    if(!update.rows.length) throw Conflict('The supplier has changed or is unavailable','WORKFLOW_CONFLICT');
    await auditWorkspace(ctx,'supplier.updated','supplier',id);
    return {id,...update.rows[0]};
  }));
  app.get(api+'/purchases',handle(managers,async({tx,req})=>{
    const page=pagination.parse(req.query);
    const match=page.search?escapeLike(page.search):'%';
    return (await tx.db.execute(sql`SELECT p.id,p.vendor_reference,p.purchased_on,s.name AS supplier,count(l.id)::int AS lot_count
      FROM priyopet_workspace.purchases p JOIN priyopet_workspace.suppliers s ON s.id=p.supplier_id
      LEFT JOIN priyopet_workspace.stock_lots l ON l.purchase_id=p.id
      WHERE p.vendor_reference ILIKE ${match} OR s.name ILIKE ${match}
      GROUP BY p.id,s.name ORDER BY p.purchased_on DESC,p.id LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.get(api+'/purchases/:id',handle(managers,async({tx,req})=>{
    const id=uuid.parse(req.params.id);
    const purchase=await first(tx,sql`SELECT p.id,s.name AS supplier,p.vendor_reference,p.purchased_on,p.created_at
      FROM priyopet_workspace.purchases p JOIN priyopet_workspace.suppliers s ON s.id=p.supplier_id WHERE p.id=${id}`);
    const {rows:lots}=await tx.db.execute(sql`SELECT l.id,m.name,l.lot_number,l.expires_on,l.purchase_unit,l.units_per_purchase,
      l.on_hand,l.state,l.cost_minor::text,x.units AS received,(l.cost_minor::numeric*x.units)::text AS original_cost_minor
      FROM priyopet_workspace.stock_lots l JOIN priyopet_workspace.medicines m ON m.id=l.medicine_id
      LEFT JOIN priyopet_workspace.stock_movements x ON x.lot_id=l.id AND x.operation_key='purchase:'||l.id::text
      WHERE l.purchase_id=${id} ORDER BY m.name,l.lot_number,l.id`);
    return {purchase,lots};
  }));
  app.get(api + '/lots', handle(managers, async ({tx,req}) => {
    const page = pagination.parse(req.query);
    const search=page.search?escapeLike(page.search):'%';
    return (await tx.db.execute(sql`SELECT s.id,m.name,m.sku,s.lot_number,s.expires_on,s.on_hand,s.state,s.cost_minor::text,
      s.purchase_unit,s.units_per_purchase,p.vendor_reference FROM priyopet_workspace.stock_lots s
      JOIN priyopet_workspace.medicines m ON m.id=s.medicine_id JOIN priyopet_workspace.purchases p ON p.id=s.purchase_id
      WHERE m.name ILIKE ${search} OR m.sku ILIKE ${search} OR m.barcode ILIKE ${search} OR s.lot_number ILIKE ${search}
      ORDER BY s.expires_on,s.id
      LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.get(api+'/lots/:id/movements',handle(managers,async({tx,req})=>{
    const id=uuid.parse(req.params.id);
    const {page,limit}=pagination.parse(req.query);
    const lot=await first(tx,sql`SELECT l.id,m.name,m.sku,l.lot_number,l.expires_on,l.on_hand,l.state,
      CASE WHEN l.state='sellable' AND l.expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date AND m.archived_at IS NULL
        THEN l.on_hand ELSE 0 END AS available
      FROM priyopet_workspace.stock_lots l JOIN priyopet_workspace.medicines m ON m.id=l.medicine_id WHERE l.id=${id}`);
    const {rows}=await tx.db.execute(sql`SELECT s.id::text,s.kind,s.units,s.reason,s.occurred_at
      FROM priyopet_workspace.stock_movements s WHERE s.lot_id=${id}
      ORDER BY s.occurred_at DESC,s.id DESC LIMIT ${limit} OFFSET ${(page-1)*limit}`);
    return {lot,movements:rows};
  }));
  app.post(api + '/purchases', handle(managers, async (ctx) => {
    if (!permitted()) throw BadRequest('Stock posting requires an approved inventory policy');
    const purchase=inventoryInputs.purchase.parse(ctx.req.body);
    const { tx,actor } = ctx;
    const fingerprint=hashToken(JSON.stringify(purchase,(_key,value)=>typeof value==='bigint'?value.toString():value));
    await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30920,hashtext(${purchase.supplierId+':'+purchase.reference}))`);
    const prior=await tx.db.execute<{id:string;request_fingerprint:string|null}>(sql`SELECT id,request_fingerprint
      FROM priyopet_workspace.purchases WHERE supplier_id=${purchase.supplierId} AND vendor_reference=${purchase.reference}`);
    if(prior.rows[0]){
      if(prior.rows[0].request_fingerprint!==fingerprint)
        throw Conflict('This supplier reference already has a different or historical receipt','WORKFLOW_CONFLICT');
      return {id:prior.rows[0].id};
    }
    await first(tx,sql`SELECT id FROM priyopet_workspace.suppliers WHERE id=${purchase.supplierId} AND archived_at IS NULL FOR SHARE`);
    const row = await first<{ id:string }>(tx,sql`INSERT INTO priyopet_workspace.purchases(supplier_id,vendor_reference,purchased_on,recorded_by,request_fingerprint)
      VALUES (${purchase.supplierId},${purchase.reference},${purchase.purchasedOn},${actor},${fingerprint}) RETURNING id`);
    for (const line of purchase.lines) {
      const units = line.packages * line.unitsPerPurchase;
      if (!Number.isSafeInteger(units) || units > 2_147_483_647) throw BadRequest('Base unit quantity is too large');
      if (line.expiresOn <= purchase.purchasedOn) throw BadRequest('The lot expiry must follow its purchase date');
      await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${line.medicineId} AND archived_at IS NULL FOR SHARE`);
      const lot = await first<{ id:string }>(tx,sql`INSERT INTO priyopet_workspace.stock_lots(medicine_id,purchase_id,lot_number,expires_on,
        purchase_unit,units_per_purchase,cost_minor,on_hand,state)
        VALUES (${line.medicineId},${row.id},${line.lot},${line.expiresOn},${line.purchaseUnit},${line.unitsPerPurchase},
        ${line.unitBaseCost.toString()},${units},'quarantine') RETURNING id`);
      await tx.db.execute(sql`INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
        VALUES (${lot.id},${'purchase:'+lot.id},${units},'purchase',${line.unitBaseCost.toString()},${actor},'Supplier received')`);
    }
    await auditWorkspace(ctx,'purchase.received','purchase',row.id);
    return row;
  },201));
  app.post(api + '/lots/:id/release', handle(managers, async (ctx) => {
    if (!permitted()) throw BadRequest('Lot release requires an approved inventory policy');
    const id = uuid.parse(ctx.req.params.id);
    const target=await first<{medicine_id:string}>(ctx.tx,sql`SELECT medicine_id FROM priyopet_workspace.stock_lots WHERE id=${id}`);
    await lockSharedMedicine(ctx.tx,target.medicine_id);
    inventoryInputs.release.parse(ctx.req.body);
    const row = await first<{ state:string; eligible:boolean }>(ctx.tx,sql`SELECT state,
      expires_on > (now() AT TIME ZONE 'Asia/Dhaka')::date AS eligible
      FROM priyopet_workspace.stock_lots WHERE id=${id} FOR UPDATE`);
    if (!row.eligible) throw Conflict('An expired lot cannot be released', 'WORKFLOW_CONFLICT');
    if (row.state !== 'sellable') {
      await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.stock_lots SET state='sellable' WHERE id=${id}`);
      await auditWorkspace(ctx,'lot.released','lot',id);
    }
    return { id,state:'sellable' };
  }));
  app.post(api + '/lots/:id/adjustments', handle(managers, async (ctx) => {
    if (!permitted()) throw BadRequest('Stock adjustment requires an approved inventory policy');
    const id = uuid.parse(ctx.req.params.id);
    const target=await first<{medicine_id:string}>(ctx.tx,sql`SELECT medicine_id FROM priyopet_workspace.stock_lots WHERE id=${id}`);
    await lockSharedMedicine(ctx.tx,target.medicine_id);
    const data=inventoryInputs.adjust.parse(ctx.req.body);
    const key = 'adjust:'+data.key;
    const lot = await first<{ on_hand:number; cost_minor:string }>(ctx.tx,sql`SELECT on_hand,cost_minor::text FROM priyopet_workspace.stock_lots WHERE id=${id} FOR UPDATE`);
    const prior = await ctx.tx.db.execute<{ lot_id:string; units:number; reason:string }>(sql`
      SELECT lot_id,units,reason FROM priyopet_workspace.stock_movements WHERE operation_key=${key}`);
    if (prior.rows[0]) {
      const original = prior.rows[0];
      if (original.lot_id !== id || original.units !== data.units || original.reason !== data.reason) throw Conflict('Adjustment key was already used with different details', 'WORKFLOW_CONFLICT');
      return { id,onHand:lot.on_hand };
    }
    const after = lot.on_hand + data.units;
    if (after < 0 || after > 2147483647) throw Conflict('Adjustment would create an invalid stock quantity', 'WORKFLOW_CONFLICT');
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.stock_lots SET on_hand=${after},state='quarantine' WHERE id=${id}`);
    await ctx.tx.db.execute(sql`INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
      VALUES (${id},${key},${data.units},'adjustment',${lot.cost_minor},${ctx.actor},${data.reason})`);
    await auditWorkspace(ctx,'lot.adjusted','lot',id);
    return { id,onHand:after };
  }));
  app.get(api+'/inventory/losses',handle(managers,async({tx,req})=>{
    const p=pagination.parse(req.query);
    const lotId=uuid.optional().parse(req.query.lot);
    return (await tx.db.execute(sql`SELECT x.id,x.classification,x.supplier_reference,l.lot_number,m.name,-s.units AS units,
      (-s.units::numeric*s.cost_minor)::text AS cost_minor,s.reason,s.occurred_at FROM priyopet_workspace.stock_losses x
      JOIN priyopet_workspace.stock_movements s ON s.id=x.movement_id JOIN priyopet_workspace.stock_lots l ON l.id=s.lot_id
      JOIN priyopet_workspace.medicines m ON m.id=l.medicine_id ${lotId?sql`WHERE l.id=${lotId}`:sql``}
      ORDER BY s.occurred_at DESC,s.id DESC LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`)).rows;
  }));
  app.post(api+'/lots/:id/losses',handle(managers,async(ctx)=>{
    if(!permitted()||process.env.PRIYOPET_SQL_INVENTORY_LOSS_POLICY_APPROVED!=='1')throw Forbidden('Stock losses require an approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({key:uuid,units:qty,classification:z.enum(['damaged','expired','missing','supplier_return']),
      supplierReference:label.optional(),reason:label,quarantineRemaining:z.boolean()}).strict().parse(ctx.req.body);
    if((data.classification==='supplier_return')!==Boolean(data.supplierReference))throw BadRequest('Supplier returns require a supplier reference');
    const {tx,actor}=ctx;
    const target=await first<{medicine_id:string}>(tx,sql`SELECT medicine_id FROM priyopet_workspace.stock_lots WHERE id=${id}`);
    await lockSharedMedicine(tx,target.medicine_id);
    const key='loss:'+data.key;
    const lot=await first<{on_hand:number;cost_minor:string;expired:boolean}>(tx,sql`SELECT on_hand,cost_minor::text,
      expires_on<=(now() AT TIME ZONE 'Asia/Dhaka')::date AS expired FROM priyopet_workspace.stock_lots WHERE id=${id} FOR UPDATE`);
    const previous=await tx.db.execute<{id:string;lot_id:string;units:number;classification:string;supplier_reference:string|null;reason:string;
      quarantine_remaining:boolean}>(sql`
      SELECT x.id,s.lot_id,s.units,x.classification,x.supplier_reference,s.reason,x.quarantine_remaining
      FROM priyopet_workspace.stock_losses x JOIN priyopet_workspace.stock_movements s ON s.id=x.movement_id WHERE s.operation_key=${key}`);
    if(previous.rows[0]){
      const old=previous.rows[0];
      if(old.lot_id!==id||old.units!==-data.units||old.classification!==data.classification||
        old.supplier_reference!==(data.supplierReference??null)||old.reason!==data.reason||old.quarantine_remaining!==data.quarantineRemaining)
        throw Conflict('This loss key already belongs to a different stock movement','WORKFLOW_CONFLICT');
      return {id:old.id,onHand:lot.on_hand};
    }
    if(data.units>lot.on_hand)throw Conflict('The loss exceeds stock on hand','WORKFLOW_CONFLICT');
    if(data.classification==='expired'&&!lot.expired)throw BadRequest('Only expired lots can use the expiry classification');
    const remaining=lot.on_hand-data.units;
    await tx.db.execute(sql`UPDATE priyopet_workspace.stock_lots SET on_hand=${remaining},
      state=CASE WHEN ${data.quarantineRemaining} THEN 'quarantine' ELSE state END WHERE id=${id}`);
    const movement=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
      VALUES(${id},${key},${-data.units},'adjustment',${lot.cost_minor},${actor},${data.reason}) RETURNING id::text`);
    const row=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.stock_losses(movement_id,classification,supplier_reference,quarantine_remaining)
      VALUES(${movement.id},${data.classification},${data.supplierReference??null},${data.quarantineRemaining}) RETURNING id`);
    await auditWorkspace(ctx,'lot.loss_recorded','stock_loss',row.id,{after:{classification:data.classification,units:data.units,
      onHand:remaining,quarantined:data.quarantineRemaining}});
    return {...row,onHand:remaining};
  },201));
}

import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, Forbidden } from '../../../errors/httpErrors.js';
import type { CommerceRepository, Scope } from '../commerce/repository.js';
import { auditWorkspace, first, label, operational, pagination, uuid, type WorkspaceHandler } from './workspaceSupport.js';

const publicId=z.string().regex(/^[a-f\d]{24}$/);
const safeQuantity=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const approval=()=>process.env.PRIYOPET_SQL_SHARED_STOCK_APPROVED==='1';
export const lotEvidenceQuery=pagination.omit({search:true}).extend({
  missing:z.enum(['true','false']).default('false'),
}).strict();

export async function refreshSharedStock(repository:CommerceRepository) {
  const {rows}=await repository.transact(tx=>tx.db.execute<{id:string}>(sql`SELECT l.sku_id AS id FROM priyopet_workspace.stock_links l
    JOIN priyopet_commerce.stock_balances b ON b.sku_id=l.sku_id
    WHERE b.on_hand<>coalesce((SELECT sum(s.on_hand) FROM priyopet_workspace.stock_lots s WHERE s.medicine_id=l.medicine_id
      AND s.state='sellable' AND s.expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date),0)
    ORDER BY l.sku_id LIMIT 250`));
  for(const {id} of rows) await repository.transact(tx=>tx.db.execute(sql`SELECT priyopet_workspace.project_shared_stock(${id})`));
  return rows.length;
}

export async function lockSharedMedicine(tx:Scope,medicineId:string) {
  await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${medicineId} AND archived_at IS NULL FOR SHARE`);
  await tx.db.execute(sql`SELECT p.id FROM priyopet_workspace.stock_links l JOIN priyopet_commerce.skus s ON s.id=l.sku_id
    JOIN priyopet_commerce.products p ON p.id=s.product_id WHERE l.medicine_id=${medicineId} FOR UPDATE OF p`);
}

export function mountStockReconciliation(app:Express,api:string,handle:WorkspaceHandler){
  app.get(api+'/inventory/lot-evidence',handle(operational,async({tx,req})=>{
    const {page,limit,missing}=lotEvidenceQuery.parse(req.query);
    // Only the recorded allocation proves which lot supplied an order line. A later
    // SKU link is a reason to inspect older deductions, never a reason to backfill them.
    const result=await tx.db.execute(sql`
      SELECT m.id,m.kind,m.occurred_at,o.order_number,l.name AS product,l.variant_label,
        (-m.delta)::text AS deducted,proof.allocated::text AS allocated,
        CASE WHEN proof.allocated=-m.delta THEN 'matched'
          WHEN proof.allocated=0 THEN 'missing' ELSE 'mismatch' END AS evidence,
        proof.lots
      FROM priyopet_sales.inventory_movements m
      JOIN priyopet_workspace.stock_links x ON x.sku_id=m.sku_id
      JOIN priyopet_sales.orders o ON o.id=m.order_id
      JOIN priyopet_sales.order_lines l ON l.id=m.line_id AND l.order_id=m.order_id AND l.sku_id=m.sku_id
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(a.units),0) AS allocated,
          coalesce(jsonb_agg(jsonb_build_object('id',b.id,'lot_number',b.lot_number,
            'units',a.units,'cost_minor',a.cost_minor::text,'expires_on',b.expires_on)
            ORDER BY b.expires_on,b.id),'[]'::jsonb) AS lots
        FROM priyopet_workspace.shop_lot_allocations a
        JOIN priyopet_workspace.stock_lots b ON b.id=a.lot_id
        WHERE a.movement_id=m.id
      ) proof
      WHERE m.kind IN ('Deduction','LegacyDeduction')
        AND (${missing==='false'} OR proof.allocated<>-m.delta)
      ORDER BY m.occurred_at DESC NULLS LAST,m.id
      LIMIT ${limit} OFFSET ${(page-1)*limit}`);
    return result.rows;
  }));
  app.get(api+'/inventory/reconciliation',handle(operational,async({tx,req})=>{
    const p=pagination.parse(req.query);
    const {rows:links}=await tx.db.execute(sql`SELECT x.sku_id AS id,m.name AS medicine,m.sku,p.name AS product,s.variant_id,
      b.on_hand::text AS projected,
      coalesce((SELECT sum(l.on_hand) FROM priyopet_workspace.stock_lots l WHERE l.medicine_id=m.id AND l.state='sellable'
        AND l.expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS eligible
      FROM priyopet_workspace.stock_links x JOIN priyopet_workspace.medicines m ON m.id=x.medicine_id
      JOIN priyopet_commerce.skus s ON s.id=x.sku_id JOIN priyopet_commerce.products p ON p.id=s.product_id
      JOIN priyopet_commerce.stock_balances b ON b.sku_id=s.id ORDER BY p.name,x.sku_id LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`);
    const {rows:reviews}=await tx.db.execute(sql`SELECT r.id,m.name AS medicine,p.name AS product,r.quantity::text,r.evidence,r.decision,r.created_at
      FROM priyopet_workspace.stock_link_reviews r JOIN priyopet_workspace.medicines m ON m.id=r.medicine_id
      JOIN priyopet_commerce.skus s ON s.id=r.sku_id JOIN priyopet_commerce.products p ON p.id=s.product_id
      ORDER BY r.created_at DESC,r.id LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`);
    const {rows:holds}=await tx.db.execute(sql`SELECT h.movement_id AS id,m.name AS medicine,h.units::text,h.exact_lot_evidence,h.decision,h.created_at
      FROM priyopet_workspace.shop_return_holds h JOIN priyopet_workspace.stock_links l ON l.sku_id=h.sku_id
      JOIN priyopet_workspace.medicines m ON m.id=l.medicine_id ORDER BY h.created_at DESC,h.movement_id
      LIMIT ${p.limit} OFFSET ${(p.page-1)*p.limit}`);
    return {links,reviews,holds,enabled:approval()};
  }));
  app.post(api+'/inventory/link-review',handle(operational,async(ctx)=>{
    const data=z.object({productId:publicId,variantId:publicId.optional(),medicineId:uuid,quantity:safeQuantity,evidence:label,
      unitsMatch:z.literal(true)}).strict().parse(ctx.req.body);
    const {tx,actor}=ctx;
    await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${data.medicineId} AND archived_at IS NULL`);
    const sku=await first<{id:string}>(tx,sql`SELECT s.id FROM priyopet_commerce.skus s JOIN priyopet_commerce.products p ON p.id=s.product_id
      WHERE p.public_id=${data.productId} AND s.variant_id IS NOT DISTINCT FROM ${data.variantId??null}
      AND p.enabled AND p.archived_at IS NULL AND s.enabled AND NOT s.retired AND (s.variant_id IS NOT NULL)=p.has_variants`);
    const row=await first<{id:string}>(tx,sql`INSERT INTO priyopet_workspace.stock_link_reviews(sku_id,medicine_id,quantity,evidence,proposed_by)
      VALUES(${sku.id},${data.medicineId},${data.quantity},${data.evidence},${actor}) RETURNING id`);
    await auditWorkspace(ctx,'shared_stock.proposed','stock_review',row.id);
    return row;
  },201));
  app.post(api+'/inventory/link-review/:id/decision',handle(operational,async(ctx)=>{
    const id=uuid.parse(ctx.req.params.id);
    const input=z.object({decision:z.enum(['linked','declined']),reviewed:z.literal(true)}).strict().parse(ctx.req.body);
    const {tx,actor}=ctx;
    const row=await first<{medicine_id:string;sku_id:string;quantity:string;proposed_by:string;decision:string|null}>(tx,sql`
      SELECT medicine_id,sku_id,quantity::text,proposed_by,decision FROM priyopet_workspace.stock_link_reviews WHERE id=${id} FOR UPDATE`);
    if(row.decision||row.proposed_by===actor) throw Conflict('A second operator must decide the open stock review','WORKFLOW_CONFLICT');
    if(input.decision==='linked'){
      if(!approval()) throw Forbidden('Shared stock linking requires approved unit and expiry policy');
      await first(tx,sql`SELECT id FROM priyopet_workspace.medicines WHERE id=${row.medicine_id} AND archived_at IS NULL FOR UPDATE`);
      const stock=await first<{on_hand:string}>(tx,sql`SELECT b.on_hand::text FROM priyopet_commerce.skus s
        JOIN priyopet_commerce.products p ON p.id=s.product_id JOIN priyopet_commerce.stock_balances b ON b.sku_id=s.id
        WHERE s.id=${row.sku_id} AND p.archived_at IS NULL AND p.enabled AND s.enabled AND NOT s.retired
        AND (s.variant_id IS NOT NULL)=p.has_variants FOR UPDATE OF p,b`);
      const actual=await first<{units:string}>(tx,sql`SELECT coalesce(sum(on_hand),0)::text AS units FROM priyopet_workspace.stock_lots
        WHERE medicine_id=${row.medicine_id} AND state='sellable' AND expires_on>(now() AT TIME ZONE 'Asia/Dhaka')::date`);
      if(actual.units!==row.quantity||stock.on_hand!==row.quantity) throw Conflict('Physical, shop and eligible lot counts must match the approved opening quantity','WORKFLOW_CONFLICT');
      const pending=await tx.db.execute(sql`SELECT 1 FROM priyopet_sales.order_lines l JOIN priyopet_sales.orders o ON o.id=l.order_id
        WHERE l.sku_id=${row.sku_id} AND (o.status NOT IN('Delivered','Cancelled') OR o.restoration='Pending') LIMIT 1`);
      if(pending.rows.length) throw Conflict('Resolve pending sales and stock recovery for this SKU first','WORKFLOW_CONFLICT');
      await tx.db.execute(sql`INSERT INTO priyopet_workspace.stock_links(sku_id,medicine_id,approved_by,opening_units)
        VALUES(${row.sku_id},${row.medicine_id},${actor},${row.quantity})`);
    }
    await tx.db.execute(sql`UPDATE priyopet_workspace.stock_link_reviews SET decision=${input.decision},decided_by=${actor},decided_at=now() WHERE id=${id}`);
    await auditWorkspace(ctx,'shared_stock.decided','stock_review',id,{after:{decision:input.decision}});
    return {id,decision:input.decision};
  }));
  app.post(api+'/inventory/reconciliation/:id/project',handle(operational,async(ctx)=>{
    if(!approval()) throw Forbidden('Shared stock projection requires approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const row=await first<{eligible:string|null}>(ctx.tx,sql`SELECT priyopet_workspace.project_shared_stock(${id},${ctx.actor})::text AS eligible`);
    if(row.eligible===null) throw BadRequest('Select a linked SKU');
    await auditWorkspace(ctx,'shared_stock.projected','stock_sku',id);
    return {id,eligible:row.eligible};
  }));
  app.post(api+'/inventory/shop-return-holds/:id/decision',handle(operational,async(ctx)=>{
    if(process.env.PRIYOPET_SQL_RETURN_DISPOSITION_APPROVED!=='1') throw Forbidden('Return disposition is awaiting approved policy');
    const id=uuid.parse(ctx.req.params.id);
    const input=z.object({decision:z.enum(['quarantine','supplier_return','discard']),note:label}).strict().parse(ctx.req.body);
    const row=await first(ctx.tx,sql`UPDATE priyopet_workspace.shop_return_holds SET decision=${input.decision},reviewed_at=now(),
      reviewed_by=${ctx.actor},review_note=${input.note} WHERE movement_id=${id} AND decision IS NULL RETURNING movement_id AS id`);
    await auditWorkspace(ctx,'shared_stock.return_reviewed','stock_return',id,{after:{decision:input.decision}});
    return row;
  }));
}

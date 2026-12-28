import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden, Unauthorized } from '../../../errors/httpErrors.js';
import type { CommerceRepository, CommerceSession, Scope } from '../commerce/repository.js';
import {auditWorkspace,first,uuid} from './workspaceSupport.js';

type CustomerPrincipal=CommerceSession&{generation:number};
const requests=z.object({kind:z.enum(['export','erasure'])}).strict();
export const customerReleaseApproved=()=>process.env.PRIYOPET_SQL_CUSTOMER_EXPORT_RELEASE_APPROVED==='1'&&
  process.env.PRIYOPET_SQL_PRIVACY_REQUEST_POLICY_APPROVED==='1';

async function activeAccount(tx:Scope, actor:CustomerPrincipal) {
  if(actor.realm!=='customer')throw Forbidden();
  const {rows}=await tx.db.execute(sql`SELECT id FROM priyopet_identity.accounts WHERE id=${actor.accountId}
    AND generation=${actor.generation} AND realm='customer' AND active AND archived_at IS NULL FOR SHARE`);
  if(!rows.length)throw Unauthorized();
}

export function customerPrivacy(repository:CommerceRepository) {
  return {
    exportShopAccount(actor:CustomerPrincipal,query:unknown){
      const {after}=z.object({after:z.string().regex(/^[a-f0-9]{24}$/).optional()}).strict().parse(query);
      return repository.transact(async tx=>{
        await activeAccount(tx,actor);
        const profile=await first(tx,sql`SELECT name,email,phone,address,district,preferred_locale,created_at
          FROM priyopet_identity.accounts WHERE id=${actor.accountId}`);
        const {rows}=await tx.db.execute<{reference:string}>(sql`SELECT o.public_id AS reference,o.order_number,o.status,
          o.subtotal_minor::text,o.delivery_minor::text,o.total_minor::text,o.created_at,
          c.status AS payment_status FROM priyopet_sales.orders o
          LEFT JOIN priyopet_sales.shop_payment_claims c ON c.order_id=o.id
          WHERE o.owner_id=${actor.accountId} ${after?sql`AND o.public_id>${after}`:sql``}
          ORDER BY o.public_id LIMIT 101`);
        const orders=rows.slice(0,100);
        await auditWorkspace({tx,actor:actor.accountId},'data_request.shop_account_exported','customer');
        return {scope:'shop-account-and-order-summary',currency:'BDT',amountUnit:'poisha',profile,orders,next:rows.length>100?orders.at(-1)!.reference:null};
      });
    },
    list(actor:CustomerPrincipal) {
      return repository.transact(async tx=>{
        await activeAccount(tx,actor);
        const linked=await tx.db.execute(sql`SELECT id FROM priyopet_workspace.clients WHERE linked_customer=${actor.accountId}
          AND archived_at IS NULL`);
        const history=await tx.db.execute(sql`SELECT d.id,d.kind,d.status,d.created_at,d.reviewed_at,
          coalesce(${customerReleaseApproved()} AND r.request_id IS NOT NULL AND w.request_id IS NULL
            AND r.expires_at>now() AND c.linked_customer=${actor.accountId} AND c.archived_at IS NULL,false) AS downloadable
          FROM priyopet_workspace.data_requests d JOIN priyopet_workspace.clients c ON c.id=d.client_id
          LEFT JOIN priyopet_workspace.customer_export_releases r ON r.request_id=d.id
          LEFT JOIN priyopet_workspace.customer_export_withdrawals w ON w.request_id=r.request_id
          WHERE d.customer_requested_by=${actor.accountId} ORDER BY d.created_at DESC,d.id LIMIT 25`);
        return {canRequest:linked.rows.length===1,history:history.rows};
      });
    },
    download(actor:CustomerPrincipal,requestId:string){
      if(!customerReleaseApproved())throw Forbidden('Customer export release is awaiting an approved privacy policy');
      const id=uuid.parse(requestId);
      return repository.transact(async tx=>{
        await activeAccount(tx,actor);
        await first(tx,sql`SELECT id FROM priyopet_workspace.data_requests
          WHERE id=${id} AND customer_requested_by=${actor.accountId} FOR UPDATE`);
        const contact=await first(tx,sql`SELECT c.name,c.phone,c.whatsapp_phone,c.email,c.address,c.locale FROM priyopet_workspace.data_requests d
          JOIN priyopet_workspace.customer_export_releases x ON x.request_id=d.id
          JOIN priyopet_workspace.clients c ON c.id=d.client_id AND c.linked_customer=x.customer_id AND c.archived_at IS NULL
          WHERE d.id=${id} AND d.customer_requested_by=${actor.accountId} AND x.customer_id=${actor.accountId}
            AND d.kind='export' AND d.status IN('approved','processed') AND x.expires_at>now()
            AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.customer_export_withdrawals w WHERE w.request_id=x.request_id)
          FOR SHARE OF c`,'The released contact export is unavailable');
        await tx.db.execute(sql`UPDATE priyopet_workspace.data_requests SET status='processed' WHERE id=${id} AND status='approved'`);
        await auditWorkspace({tx,actor:actor.accountId},'data_request.customer_download','data_request',id);
        return Buffer.from(JSON.stringify({scope:'verified client contact data',contact},null,2));
      });
    },
    create(actor:CustomerPrincipal, body:unknown) {
      const {kind}=requests.parse(body);
      return repository.transact(async tx=>{
        await activeAccount(tx,actor);
        const linked=await tx.db.execute<{id:string}>(sql`SELECT id FROM priyopet_workspace.clients WHERE linked_customer=${actor.accountId}
          AND archived_at IS NULL FOR SHARE`);
        if(linked.rows.length!==1) throw Forbidden('Request an account link review with the clinic before filing this request online');
        const result=await tx.db.execute<{id:string;kind:string;status:string;created_at:Date}>(sql`INSERT INTO priyopet_workspace.data_requests(client_id,kind,customer_requested_by)
          VALUES(${linked.rows[0].id},${kind},${actor.accountId})
          ON CONFLICT(customer_requested_by,kind) WHERE customer_requested_by IS NOT NULL AND status IN ('review','approved')
          DO NOTHING RETURNING id,kind,status,created_at`);
        if(result.rows[0]){
          await auditWorkspace({tx,actor:actor.accountId},'data_request.submitted','data_request',result.rows[0].id,
            {after:{kind,status:'review'}});
          return result.rows[0];
        }
        const existing=await tx.db.execute(sql`SELECT id,kind,status,created_at FROM priyopet_workspace.data_requests
          WHERE customer_requested_by=${actor.accountId} AND kind=${kind} AND status IN ('review','approved')`);
        if(!existing.rows[0]) throw Conflict('The request was reviewed. Refresh the request list before submitting again.','WORKFLOW_CONFLICT');
        return existing.rows[0];
      });
    },
  };
}

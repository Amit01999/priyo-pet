import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Conflict, Forbidden } from '../../../errors/httpErrors.js';
import { hashToken } from '../../../utils/tokens.js';
import { auditWorkspace, first, label, type ActionContext } from './workspaceSupport.js';

export const documentDeliveryInput=z.object({channel:z.enum(['email','whatsapp']),verifiedRecipient:z.literal(true)}).strict();
export const documentDeliveryApproved=()=>process.env.PRIYOPET_SQL_DOCUMENT_DELIVERY_APPROVED==='1';
type Delivery=z.infer<typeof documentDeliveryInput>;

export async function enqueuePrivateDocument(ctx:ActionContext, kind:'prescription'|'invoice', id:string, clientId:string, data:Delivery,
  render:()=>Promise<Buffer>) {
  if(!documentDeliveryApproved()) throw Forbidden('Private document delivery requires an approved privacy policy');
  const ttl=z.coerce.number().int().min(1).max(1440).parse(process.env.PRIYOPET_SQL_DOCUMENT_DELIVERY_TTL_MINUTES);
  const template=label.parse(kind==='invoice'?process.env.PRIYOPET_SQL_INVOICE_DELIVERY_TEMPLATE:
    process.env.PRIYOPET_SQL_PRESCRIPTION_DELIVERY_TEMPLATE);
  const {tx}=ctx;
  const contactColumn=data.channel==='email'?sql`email`:sql`coalesce(whatsapp_phone,phone)`;
  const client=await first<{destination:string|null;locale:string}>(tx,sql`SELECT locale,${contactColumn} AS destination
    FROM priyopet_workspace.clients WHERE id=${clientId} AND archived_at IS NULL FOR SHARE`);
  if(!client.destination)throw Conflict('The verified destination is unavailable','WORKFLOW_CONFLICT');
  const destination=client.destination.toLowerCase();
  const key=hashToken(data.channel+':'+destination);
  const eligibility=await first<{single_recipient:boolean;allowed:boolean;configured:boolean}>(tx,sql`SELECT
    NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients c WHERE c.id<>${clientId} AND c.archived_at IS NULL
      AND lower(${contactColumn})=${destination}) AS single_recipient,
    coalesce((SELECT allowed FROM priyopet_workspace.consent_events WHERE client_id=${clientId}
      AND channel=${data.channel} AND purpose='operational' ORDER BY id DESC LIMIT 1),false) AS allowed,
    EXISTS(SELECT 1 FROM priyopet_workspace.message_templates WHERE code=${template} AND channel=${data.channel}
      AND locale=${client.locale} AND approved_at IS NOT NULL AND retired_at IS NULL) AS configured`);
  if(!eligibility.single_recipient||!eligibility.allowed||!eligibility.configured)
    throw Forbidden('Verify a unique consenting recipient and an approved template before sharing the document');
  const dedup='document:'+kind+':'+id+':'+key;
  const inserted=await tx.db.execute<{id:string}>(sql`INSERT INTO priyopet_workspace.message_jobs
    (client_id,dedup_key,channel,purpose,template_code,locale,due_at)
    VALUES(${clientId},${dedup},${data.channel},'operational',${template},${client.locale},now())
    ON CONFLICT(dedup_key) DO NOTHING RETURNING id`);
  const job=inserted.rows[0];
  if(!job)return first(tx,sql`SELECT id,status FROM priyopet_workspace.message_jobs WHERE dedup_key=${dedup}`);
  const pdf=await render();
  await tx.db.execute(sql`INSERT INTO priyopet_workspace.document_delivery_payloads
    (job_id,document_kind,document_id,filename,destination_digest,payload,expires_at)
    VALUES(${job.id},${kind},${id},${kind+'.pdf'},${key},${pdf},now()+make_interval(mins=>${ttl}))`);
  await auditWorkspace(ctx,kind+'.queued_for_delivery',kind,id);
  return { id:job.id,status:'queued' };
}

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { generateOpaqueToken } from '../../../utils/tokens.js';
import type { Scope, CommerceRepository } from '../commerce/repository.js';

export const verificationEnabled = () => process.env.PRIYOPET_SQL_QR_AUDIENCE==='minimal-public';

export async function issueVerification(tx:Scope, kind:'prescription'|'invoice', id:string) {
  if(!verificationEnabled()) return;
  const field=kind==='prescription'?sql`prescription_id`:sql`invoice_id`;
  if(kind==='prescription') await tx.db.execute(sql`UPDATE priyopet_workspace.document_verifications d
    SET revoked_at=now() FROM priyopet_workspace.prescriptions old,priyopet_workspace.prescriptions current
    WHERE d.prescription_id=old.id AND current.id=${id} AND old.visit_id=current.visit_id AND old.version<current.version AND d.revoked_at IS NULL`);
  await tx.db.execute(sql`INSERT INTO priyopet_workspace.document_verifications(reference,${field})
    VALUES (${generateOpaqueToken()},${id}) ON CONFLICT (${field}) DO NOTHING`);
}

export async function verificationForDocument(tx:Scope, kind:'prescription'|'invoice', id:string) {
  if(!verificationEnabled()) return;
  const field=kind==='prescription'?sql`prescription_id`:sql`invoice_id`;
  const result=await tx.db.execute<{reference:string}>(sql`SELECT reference FROM priyopet_workspace.document_verifications WHERE ${field}=${id}`);
  const row=result.rows[0];
  const origin=process.env.PRIYOPET_RELEASE_ORIGIN || 'http://127.0.0.1:4406';
  return row && origin+'/api/document-verification/'+row.reference;
}

export async function publicDocumentStatus(repo:CommerceRepository, raw:string) {
  const reference=z.string().regex(/^[a-f0-9]{64}$/).safeParse(raw);
  if(!reference.success || !verificationEnabled()) return 'unrecognized';
  const result=await repo.read(({db})=>db.execute<{revoked_at:Date|null}>(sql`SELECT revoked_at
    FROM priyopet_workspace.document_verifications WHERE reference=${reference.data}`));
  const row=result.rows[0];
  if(!row) return 'unrecognized';
  return row.revoked_at?'no_longer_current':'valid';
}

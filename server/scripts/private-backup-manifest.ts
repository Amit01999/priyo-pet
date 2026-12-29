import { createHash } from 'node:crypto';
import type { PoolClient, QueryResult } from 'pg';
import { z } from 'zod';

export const recoveryDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const privateFileManifest = z.object({
  version: z.literal(1),
  files: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  signatureVersions: z.number().int().nonnegative(),
  bytes: z.string().regex(/^\d+$/),
  digest: recoveryDigest,
}).strict();

type AttachmentVersion = {
  id: string;
  metadata: string;
  checksum: string;
  bytes: number;
  active: boolean;
  consistent: boolean;
};

/** Call inside the same read-only snapshot exported for pg_dump. */
export async function describePrivateFiles(client: Pick<PoolClient,'query'>): Promise<z.infer<typeof privateFileManifest>> {
  const hash = createHash('sha256');
  let cursor: string | null = null;
  let files = 0;
  let active = 0;
  let bytes = 0n;
  for (;;) {
    // Hash the durable bytes and include ownership and retention metadata. Dates are canonical across database timezones.
    const { rows }: QueryResult<AttachmentVersion> = await client.query<AttachmentVersion>(`SELECT f.id, f.bytes, f.removed_at IS NULL AS active,
      jsonb_build_array(f.pet_id,f.visit_id,f.uploaded_by,f.kind,f.media_type,f.caption,
        f.captured_on::text,extract(epoch FROM f.uploaded_at),extract(epoch FROM f.removed_at))::text AS metadata,
      encode(sha256(f.payload),'hex') AS checksum,
      octet_length(f.payload)=f.bytes AND NOT EXISTS (
        SELECT 1 FROM priyopet_workspace.private_object_copies c
        WHERE c.file_id=f.id AND c.content_digest<>encode(sha256(f.payload),'hex')
      ) AS consistent
      FROM priyopet_workspace.private_files f WHERE $1::uuid IS NULL OR id>$1::uuid ORDER BY id LIMIT 500`, [cursor]);
    for (const row of rows) {
      if (!row.consistent) throw new Error('Private attachment version differs from its stored evidence');
      hash.update(JSON.stringify([row.id, row.metadata, row.bytes, row.checksum]) + '\n');
      bytes += BigInt(row.bytes);
      files++;
      if (row.active) active++;
    }
    if (rows.length < 500) break;
    cursor = rows[rows.length - 1].id;
  }
  const signatures=await client.query<{present:boolean}>(`SELECT to_regclass(
    'priyopet_workspace.doctor_signature_versions') IS NOT NULL AS present`);
  let signatureVersions=0;
  if(signatures.rows[0]?.present){
    const versions=await client.query<{id:string;bytes:number;sha256:string;manifest:string}>(`
      SELECT s.id,octet_length(s.png) AS bytes,encode(sha256(s.png),'hex') AS sha256,
        jsonb_build_array(s.doctor_id,extract(epoch FROM s.created_at),extract(epoch FROM s.retired_at),
          coalesce((SELECT jsonb_agg(e.prescription_id ORDER BY e.prescription_id)
            FROM priyopet_workspace.prescription_signature_evidence e WHERE e.signature_id=s.id),'[]'::jsonb))::text AS manifest
      FROM priyopet_workspace.doctor_signature_versions s ORDER BY s.id`);
    for(const version of versions.rows) {
      hash.update(JSON.stringify(['doctor-signature',version.id,version.manifest,version.bytes,version.sha256])+'\n');
      bytes+=BigInt(version.bytes);
    }
    signatureVersions=versions.rows.length;
  }
  return { version: 1, files, active, signatureVersions, bytes: bytes.toString(), digest: hash.digest('hex') };
}

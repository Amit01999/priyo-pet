import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { z } from 'zod';

export type PrivateUpload = { id: string; media_type: string; bytes: number; checksum: string };
export type PrivateUploadStore = {
  grant: (upload: PrivateUpload) => Promise<{ url: string; headers: Record<string, string> }>;
  read: (upload: PrivateUpload) => Promise<Buffer>;
};

export function configuredPrivateUploads(env: NodeJS.ProcessEnv, profile: 'staging' | 'production'): PrivateUploadStore | undefined {
  if (env.PRIYOPET_PRIVATE_UPLOADS_APPROVED !== '1') return;
  const settings = z.object({
    PRIYOPET_PRIVATE_UPLOAD_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{2,61}$/),
    PRIYOPET_PRIVATE_UPLOAD_REGION: z.string().regex(/^[a-z0-9-]+$/),
    PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY: z.string().min(12),
    PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY: z.string().min(24),
  }).parse(env);
  const bucket = settings.PRIYOPET_PRIVATE_UPLOAD_BUCKET;
  if (!bucket.endsWith('-' + profile)) throw new Error('Private upload bucket does not match the deployment profile');
  const client = new S3Client({
    region: settings.PRIYOPET_PRIVATE_UPLOAD_REGION,
    credentials: {
      accessKeyId: settings.PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY,
      secretAccessKey: settings.PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY,
    },
    maxAttempts: 1,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const target = (id: string) => ({ Bucket: bucket, Key: 'temporary-uploads/' + id });
  return {
    async grant(upload) {
      const checksum = Buffer.from(upload.checksum, 'hex').toString('base64');
      const url = await getSignedUrl(client, new PutObjectCommand({
        ...target(upload.id), ContentType: upload.media_type, ContentLength: upload.bytes,
        ChecksumSHA256: checksum, IfNoneMatch: '*',
      }), {
        expiresIn: 300,
        signableHeaders: new Set(['content-type', 'content-length', 'if-none-match', 'x-amz-checksum-sha256']),
        unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
      });
      return { url, headers: { 'Content-Type': upload.media_type, 'If-None-Match': '*', 'x-amz-checksum-sha256': checksum } };
    },
    async read(upload) {
      const response = await client.send(new GetObjectCommand(target(upload.id)), { abortSignal: AbortSignal.timeout(8000) });
      const stream = response.Body;
      if (!stream || !('destroy' in stream)) throw new Error('Private upload is unavailable');
      try {
        if (response.ContentLength !== upload.bytes || response.ContentType !== upload.media_type) {
          throw new Error('Unexpected object metadata');
        }
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        for await (const data of stream) {
          const chunk = typeof data === 'string' ? Buffer.from(data) : data;
          bytes += chunk.length;
          if (bytes > upload.bytes) throw new Error('Unexpected object size');
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks, bytes);
        if (bytes !== upload.bytes || createHash('sha256').update(buffer).digest('hex') !== upload.checksum) {
          throw new Error('Unexpected object digest');
        }
        return buffer;
      } finally {
        stream.destroy();
      }
    },
  };
}

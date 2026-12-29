import { createHash } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client, type GetObjectCommandOutput } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { z } from 'zod';

export type PrivateUpload = { id: string; media_type: string; bytes: number; checksum: string };
export type PrivateUploadStore = {
  grant: (upload: PrivateUpload) => Promise<{ url: string; headers: Record<string, string> }>;
  read: (upload: PrivateUpload) => Promise<Buffer>;
};
export const isBackblazeProvider=(value?:string)=>['b2','backblaze','backblazeb2'].includes(value?.trim().toLowerCase().replace(/[\s_-]+/g,'')??'');
export type ObjectStorageConfiguration={bucket:string;provider:string;client:S3Client;prefix?:string};

export function privateUploadConfiguration(env: NodeJS.ProcessEnv, profile: 'staging' | 'production') {
  const settings = z.object({
    PRIYOPET_PRIVATE_UPLOAD_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{2,61}$/),
    PRIYOPET_PRIVATE_UPLOAD_REGION: z.string().regex(/^[a-z0-9-]+$/),
    PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY: z.string().min(12),
    PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY: z.string().min(24),
  }).parse(env);
  const bucket = settings.PRIYOPET_PRIVATE_UPLOAD_BUCKET;
  if (!bucket.endsWith('-' + profile)) throw new Error('Private upload bucket does not match the deployment profile');
  const provider = isBackblazeProvider(env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER)?'b2':z.literal('aws').default('aws').parse(env.PRIYOPET_PRIVATE_UPLOAD_PROVIDER);
  const region = settings.PRIYOPET_PRIVATE_UPLOAD_REGION;
  const endpoint = env.PRIYOPET_PRIVATE_UPLOAD_ENDPOINT;
  if (provider==='b2' ? bucket!=='priyopet-medical-'+profile || endpoint!==`https://s3.${region}.backblazeb2.com` : Boolean(endpoint))
    throw new Error('Unexpected medical bucket or storage endpoint for this deployment');
  return { bucket, provider, client: new S3Client({
    region: settings.PRIYOPET_PRIVATE_UPLOAD_REGION,
    ...(endpoint ? {endpoint,forcePathStyle:true} : {}),
    credentials: {
      accessKeyId: settings.PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY,
      secretAccessKey: settings.PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY,
    },
    maxAttempts: 1,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  }) };
}

export async function readCheckedPrivateObject(response:GetObjectCommandOutput, expected:Pick<PrivateUpload,'bytes'|'checksum'>, mediaType?:string) {
  const stream = response.Body;
  if (!stream || !('destroy' in stream)) throw new Error('Private object is unavailable');
  try {
    if (response.ContentLength !== expected.bytes || (mediaType && response.ContentType !== mediaType))
      throw new Error('Unexpected private object metadata');
    const buffer=Buffer.alloc(expected.bytes);
    let offset=0;
    for await (const input of stream) {
      const chunk = typeof input === 'string' ? Buffer.from(input) : input;
      if (offset+chunk.length>expected.bytes) throw new Error('Unexpected private object size');
      buffer.set(chunk,offset);
      offset+=chunk.length;
    }
    if (offset !== expected.bytes || createHash('sha256').update(buffer).digest('hex') !== expected.checksum)
      throw new Error('Unexpected private object digest');
    return buffer;
  } finally { stream.destroy(); }
}

export function configuredPrivateUploads(env: NodeJS.ProcessEnv, profile: 'staging' | 'production'): PrivateUploadStore | undefined {
  if (env.PRIYOPET_PRIVATE_UPLOADS_APPROVED !== '1') return;
  const configuration=privateUploadConfiguration(env,profile);
  if (configuration.provider==='b2' && env.PRIYOPET_SQL_PRIVATE_OBJECTS_APPROVED!=='1') throw new Error('The medical storage mirror must be enabled for direct B2 upload');
  return createPrivateUploadStore(configuration);
}

export function createPrivateUploadStore({bucket,client,provider,prefix=''}:ObjectStorageConfiguration):PrivateUploadStore {
  const target = (id: string) => ({ Bucket: bucket, Key: prefix+'temporary-uploads/' + id });
  return {
    async grant(upload) {
      const checksum = Buffer.from(upload.checksum, 'hex').toString('base64');
      // B2 signs portable user metadata. Completion independently checks the actual bytes for both providers.
      const integrity = provider==='b2' ? { Metadata:{sha256:upload.checksum} } : { ChecksumSHA256:checksum, IfNoneMatch:'*' };
      const header = provider==='b2' ? 'x-amz-meta-sha256' : 'x-amz-checksum-sha256';
      const url = await getSignedUrl(client, new PutObjectCommand({
        ...target(upload.id), ContentType: upload.media_type, ContentLength: upload.bytes,
        ...integrity,
      }), {
        expiresIn: 300,
        signableHeaders: new Set(['content-type', 'content-length', 'if-none-match', header]),
        unhoistableHeaders: new Set([header]),
      });
      return { url, headers: provider==='b2' ? {'Content-Type':upload.media_type,[header]:upload.checksum} :
        {'Content-Type':upload.media_type,'If-None-Match':'*',[header]:checksum} };
    },
    async read(upload) {
      const response = await client.send(new GetObjectCommand(target(upload.id)), { abortSignal: AbortSignal.timeout(8000) });
      return readCheckedPrivateObject(response,upload,upload.media_type);
    },
  };
}

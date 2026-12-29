import { z } from 'zod';
import { b2Bucket,b2Endpoint,b2Region,productionMediaConfiguration } from './b2Media.js';

export const b2VerificationPrefix='verification/round941/';
const settings=z.object({accessKey:z.string().min(12),secretKey:z.string().min(24)}).strict();
const evidence=z.object({applicationKeyExpirationTimestamp:z.number().int(),apiInfo:z.object({storageApi:z.object({s3ApiUrl:z.literal(b2Endpoint),
  allowed:z.object({buckets:z.array(z.object({name:z.literal(b2Bucket)})).length(1),namePrefix:z.literal(b2VerificationPrefix),
    capabilities:z.array(z.string())})})})});
const known=new Set(['listBuckets','readBuckets','listFiles','readFiles','shareFiles','writeFiles','deleteFiles']);
const required=['listFiles','readFiles','writeFiles','deleteFiles'];

export function validateB2PreviewAuthorization(data:unknown,now=Date.now()) {
  const checked=evidence.parse(data);
  const {capabilities}=checked.apiInfo.storageApi.allowed;
  if(checked.applicationKeyExpirationTimestamp<=now||checked.applicationKeyExpirationTimestamp>now+72*3600_000||
    required.some(capability=>!capabilities.includes(capability))||capabilities.some(capability=>!known.has(capability)))
    throw new Error('Preview storage requires a temporary, strictly scoped verification key');
}

export async function previewB2Configuration(env:NodeJS.ProcessEnv) {
  if(env.VERCEL_ENV!=='preview'||env.PRIYOPET_RELEASE_PROFILE!=='staging'||env.PRIYOPET_B2_PREVIEW_APPROVED!=='1')return;
  if(env.PRIYOPET_RELEASE_ORIGIN!=='https://priyopet-frontend-git-crm-bepros-projects.vercel.app')
    throw new Error('Preview storage requires the protected PriyoPet staging origin');
  if(env.PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY||env.PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY)throw new Error('Preview uses separately scoped verification credentials');
  const {accessKey,secretKey}=settings.parse({accessKey:env.PRIYOPET_B2_PREVIEW_ACCESS_KEY,secretKey:env.PRIYOPET_B2_PREVIEW_SECRET_KEY});
  const response=await fetch('https://api.backblazeb2.com/b2api/v4/b2_authorize_account',{headers:{
    Authorization:'Basic '+Buffer.from(accessKey+':'+secretKey).toString('base64'),
  },redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!response.ok){await response.body?.cancel();throw new Error('Preview storage could not be authorized');}
  validateB2PreviewAuthorization(await response.json());
  return {...productionMediaConfiguration({PRIYOPET_PRIVATE_UPLOAD_PROVIDER:'b2',PRIYOPET_PRIVATE_UPLOAD_BUCKET:b2Bucket,
    PRIYOPET_PRIVATE_UPLOAD_ENDPOINT:b2Endpoint,PRIYOPET_PRIVATE_UPLOAD_REGION:b2Region,PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY:accessKey,
    PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY:secretKey}),prefix:b2VerificationPrefix};
}

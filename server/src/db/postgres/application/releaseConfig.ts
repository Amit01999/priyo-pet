import { z } from 'zod';

export const releaseKey=z.string().regex(/^[a-f0-9]{64}$/i);
export const releaseOrigin=z.string().url().refine(value=>{
  const url=new URL(value);
  return url.protocol==='https:'&&url.origin===value&&url.hostname.includes('.')&&
    !/(?:^|\.)(?:localhost|test|example|invalid|local)$/.test(url.hostname)&&
    !/^\d+(?:\.\d+){3}$/.test(url.hostname)&&!url.hostname.includes(':');
});
export const releaseDatabase='priyopet_release';
export const releaseRuntimeRole='priyopet_release_runtime';

export function assertReleaseIsolation(env:NodeJS.ProcessEnv){
  if(env.PRIYOPET_SQL_ISOLATED==='1'||env.PRIYOPET_SQL_API_DOCS_APPROVED==='1'||
    Object.entries(env).some(([name,value])=>name.startsWith('PRIYOPET_SQL_SANDBOX_')&&Boolean(value)))
    throw new Error('Remove isolated, sandbox and local documentation settings');
}

export function readReleaseConfig(env:NodeJS.ProcessEnv){
  const input=z.object({
    NODE_ENV:z.literal('production'),
    PRIYOPET_RELEASE_ENABLED:z.literal('1'),
    PRIYOPET_RELEASE_PROFILE:z.enum(['staging','production']),
    PRIYOPET_RELEASE_ORIGIN:releaseOrigin,
    PRIYOPET_RELEASE_DATABASE_URL:z.string().url(),
    PRIYOPET_RELEASE_DATABASE_CA_FILE:z.string().min(1),
    PRIYOPET_RELEASE_DATABASE_POOL:z.coerce.number().int().min(1).max(32).default(8),
    PRIYOPET_RELEASE_PORT:z.coerce.number().int().min(1024).max(65535).default(4410),
    PRIYOPET_RELEASE_MERCHANT:z.string().regex(/^01[3-9]\d{8}$/).optional(),
    PRIYOPET_RELEASE_CAMPAIGN_BOOKING:z.enum(['0','1']).default('0'),
    PRIYOPET_SQL_ACCESS_KEY:releaseKey,
    PRIYOPET_SQL_MFA_KEY:releaseKey,
  }).parse(env);
  const url=new URL(input.PRIYOPET_RELEASE_DATABASE_URL);
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.pathname!=='/'+releaseDatabase||url.username!==releaseRuntimeRole||
    !url.password||!url.hostname||url.search||url.hash)throw new Error('Invalid release database target');
  if(input.PRIYOPET_SQL_ACCESS_KEY.toLowerCase()===input.PRIYOPET_SQL_MFA_KEY.toLowerCase()||
    input.PRIYOPET_RELEASE_MERCHANT==='01700000000')throw new Error('Fixture configuration cannot be used in the release runtime');
  assertReleaseIsolation(env);
  const port=Number(url.port||5432);
  if(!Number.isInteger(port)||port<1||port>65535||port===55432||port===55433||(port>=55434&&port<=55489))
    throw new Error('Invalid release database port');
  return {profile:input.PRIYOPET_RELEASE_PROFILE,origin:input.PRIYOPET_RELEASE_ORIGIN,
    apiPort:input.PRIYOPET_RELEASE_PORT,merchant:input.PRIYOPET_RELEASE_MERCHANT,
    campaignRegistration:input.PRIYOPET_RELEASE_CAMPAIGN_BOOKING==='1',
    database:{host:url.hostname,port,database:releaseDatabase,user:releaseRuntimeRole,password:decodeURIComponent(url.password),
      max:input.PRIYOPET_RELEASE_DATABASE_POOL,caFile:input.PRIYOPET_RELEASE_DATABASE_CA_FILE},
    identity:{accessKey:Buffer.from(input.PRIYOPET_SQL_ACCESS_KEY,'hex'),mfaEncryptionKey:Buffer.from(input.PRIYOPET_SQL_MFA_KEY,'hex')}};
}

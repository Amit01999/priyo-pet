import {createHmac,timingSafeEqual} from 'node:crypto';
import express,{type Express} from 'express';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {hashToken} from '../../../utils/tokens.js';
import type {CommerceRepository} from '../commerce/repository.js';
import type {MessageTransport} from './business.js';
import {reconcileProviderDelivery} from './communicationQueue.js';

export const bdDestination=z.string().regex(/^\+8801[3-9]\d{8}$/);
const providerRef=z.string().regex(/^[a-zA-Z0-9_.:-]{1,200}$/);
const submission=z.discriminatedUnion('status',[
  z.object({status:z.literal('accepted'),reference:providerRef}),
  z.object({status:z.literal('rejected'),retryable:z.boolean().default(false)}),
]);
export const smsCallback=z.discriminatedUnion('event',[
  z.object({event:z.literal('delivery'),reference:providerRef,status:z.enum(['sent','delivered','failed'])}).strict(),
  z.object({event:z.literal('opt_out'),destination:bdDestination}).strict(),
]);
export const smsSignature=z.string().regex(/^sha256=[a-f0-9]{64}$/);

export function localSmsGateway(settings:{origin:string;token:string}):MessageTransport {
  const base=new URL(settings.origin);
  if(!['http:','https:'].includes(base.protocol)||base.hostname!=='127.0.0.1'||base.pathname!=='/'||
    !base.port||base.username||base.password||base.search||base.hash||settings.token.length<24) {
    throw new Error('Invalid local SMS gateway configuration');
  }
  return smsGateway(base,settings.token);
}

export function managedSmsGateway(settings:{origin:string;token:string}):MessageTransport {
  const base = new URL(settings.origin);
  if(base.protocol!=='https:'||base.origin!==settings.origin||!base.hostname.includes('.')||
      /^[\d.]+$/.test(base.hostname)||/\.(?:local|test|invalid)$/.test(base.hostname)||settings.token.length<24) {
    throw new Error('Invalid approved SMS bridge configuration');
  }
  return smsGateway(base,settings.token);
}

function smsGateway(base:URL,token:string):MessageTransport {
  const endpoint=new URL('/v1/sms/submissions',base);
  return {async send(input) {
    if(input.channel!=='sms'||input.document||!bdDestination.safeParse(input.destination).success)return {status:'failed'};
    try {
      const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':input.idempotencyKey},
        body:JSON.stringify({destination:input.destination,template:input.template,locale:input.locale,body:input.body})});
      if(response.status>=500){await response.body?.cancel();return {status:'uncertain'};}
      const result=submission.safeParse(await response.json());
      if(!result.success)return {status:'uncertain'};
      if(result.data.status==='rejected')return {status:'failed',retryable:result.data.retryable};
      return response.ok?{status:'sent',reference:result.data.reference}:{status:'uncertain'};
    } catch {return {status:'uncertain'};}
  }};
}

export function mountSmsGatewayReceiver(app:Express,repository:CommerceRepository,secret:string) {
  if(secret.length<32)throw new Error('Invalid approved SMS webhook configuration');
  app.post('/api/providers/sms/webhook',express.raw({type:'application/json',limit:'8kb',inflate:false}),async (req,res,next)=>{
    if(!Buffer.isBuffer(req.body)){res.sendStatus(415);return;}
    const header=smsSignature.safeParse(req.get('x-priyopet-sms-signature'));
    const expected=createHmac('sha256',secret).update(req.body).digest();
    if(!header.success||!timingSafeEqual(expected,Buffer.from(header.data.slice(7),'hex'))){res.sendStatus(403);return;}
    let body:unknown;
    try {body=JSON.parse(req.body.toString('utf8'));}catch{res.sendStatus(400);return;}
    const parsed=smsCallback.safeParse(body);
    if(!parsed.success){res.sendStatus(400);return;}
    const event=parsed.data;
    try {
      await repository.transact(async tx=>{
        if(event.event==='opt_out') {
          const key=hashToken('sms:'+event.destination);
          await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30915,hashtext(${key}))`);
          await tx.db.execute(sql`INSERT INTO priyopet_workspace.channel_suppressions(channel,destination_digest,reason)
            VALUES ('sms',${key},'opt_out') ON CONFLICT DO NOTHING`);
          return;
        }
        await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30917,hashtext(${'sms:'+event.reference}))`);
        await tx.db.execute(sql`INSERT INTO priyopet_workspace.provider_delivery_events(channel,provider_reference,status)
          VALUES ('sms',${event.reference},${event.status}) ON CONFLICT DO NOTHING`);
        await reconcileProviderDelivery(tx,'sms',event.reference);
      });
      res.sendStatus(204);
    } catch(error){next(error);}
  });
}

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import express, { type Express } from 'express';
import nodemailer from 'nodemailer';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { MessageTransport } from './business.js';
import type { CommerceRepository } from '../commerce/repository.js';
import { hashToken } from '../../../utils/tokens.js';
import { reconcileProviderDelivery } from './communicationQueue.js';

type WhatsAppConfig = { version:string; phoneNumberId:string; accessToken:string; locales:{'en-BD':string;'bn-BD':string} };
type EmailConfig = { host:string; port:number; user:string; password:string; sender:string; subject:string };

/** Build providers for separately approved use. The isolated application never constructs this transport. */
export function configureMessageTransport(config: { whatsapp?:WhatsAppConfig; email?:EmailConfig; sms?:MessageTransport }): MessageTransport {
  if(config.whatsapp && (!/^v\d+\.\d+$/.test(config.whatsapp.version)||!/^\d{6,32}$/.test(config.whatsapp.phoneNumberId)))
    throw new Error('Invalid approved WhatsApp endpoint configuration');
  const email = config.email && nodemailer.createTransport({ host:config.email.host,port:config.email.port,
    secure:config.email.port===465,requireTLS:config.email.port!==465,auth:{user:config.email.user,pass:config.email.password},
    connectionTimeout:7000,greetingTimeout:7000,socketTimeout:10000,disableFileAccess:true,disableUrlAccess:true });
  return {
    async send(input) {
      if(input.channel==='sms') return input.document?{status:'failed'}:config.sms?.send(input) ?? {status:'failed'};
      if(input.channel==='email') {
        if(!email||!config.email||!z.string().email().safeParse(input.destination).success) return {status:'failed'};
        try {
          const sent=await email.sendMail({from:config.email.sender,to:input.destination,subject:config.email.subject,text:input.body,
            ...(input.document&&{attachments:[{filename:input.document.filename,content:input.document.content,contentType:'application/pdf'}]})});
          return sent.accepted.length===1 ? {status:'sent',reference:sent.messageId} : {status:'failed'};
        } catch (error) {
          const code=(error as {responseCode?:number})?.responseCode;
          if(code&&code>=400&&code<600)return {status:'failed',retryable:code<500};
          return {status:'uncertain'};
        }
      }
      const wa=config.whatsapp;
      if(!wa || !/^[+]8801[3-9][\d]{8}$/.test(input.destination) || !/^[a-z\d_]+$/.test(input.template)) return {status:'failed'};
      try {
        const endpoint='https://graph.facebook.com/'+wa.version+'/'+wa.phoneNumberId;
        const authorization='Bearer '+wa.accessToken;
        let components:unknown[]|undefined;
        if(input.document) {
          const form=new FormData();
          form.set('messaging_product','whatsapp');
          form.set('file',new Blob([new Uint8Array(input.document.content)],{type:'application/pdf'}),input.document.filename);
          const upload=await fetch(endpoint+'/media',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
            headers:{Authorization:authorization},body:form});
          if(!upload.ok) return {status:'failed',retryable:upload.status===429};
          const media=z.object({id:z.string().regex(/^\d{1,100}$/)}).safeParse(await upload.json());
          if(!media.success)return {status:'failed'};
          components=[{type:'header',parameters:[{type:'document',document:{id:media.data.id,filename:input.document.filename}}]}];
        }
        const result=await fetch(endpoint+'/messages',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{
            Authorization:authorization,'Content-Type':'application/json',
          },body:JSON.stringify({messaging_product:'whatsapp',to:input.destination.slice(1),type:'template',
            template:{name:input.template,language:{code:wa.locales[input.locale]},components}}),
        });
        if(!result.ok) return result.status>=400&&result.status<500?
          {status:'failed',retryable:result.status===429}:{status:'uncertain'};
        const accepted=z.object({messages:z.array(z.object({id:z.string().min(1).max(200)})).min(1)}).safeParse(await result.json());
        return accepted.success ? {status:'sent',reference:accepted.data.messages[0].id} : {status:'uncertain'};
      } catch { return {status:'uncertain'}; }
    },
  };
}

export const whatsappEvent = z.object({ entry:z.array(z.object({ changes:z.array(z.object({value:z.object({
  metadata:z.object({phone_number_id:z.string()}),
  messages:z.array(z.object({id:z.string().max(200).optional(),timestamp:z.string().optional(),
    type:z.string(),from:z.string(),text:z.object({body:z.string()}).optional()})).optional(),
  statuses:z.array(z.object({id:z.string().max(200),status:z.string()})).optional(),
})})).max(100) })).max(100) });
export const whatsappSignature = z.string().regex(/^sha256=[a-f\d]{64}$/);
export const whatsappVerification = z.object({
  'hub.mode':z.literal('subscribe'), 'hub.verify_token':z.string(), 'hub.challenge':z.string().regex(/^\d{1,100}$/),
});

/** accepts only an authenticated Meta envelope obtained from an approved receiver using unmodified request bytes */
export async function recordWhatsAppCallback(repository:CommerceRepository,input:{
  body:Buffer; signature:string; configuredPhoneId:string; webhookSecret:string;
}) {
  if(input.body.length>256*1024 || !whatsappSignature.safeParse(input.signature).success) return false;
  const expected=createHmac('sha256',input.webhookSecret).update(input.body).digest();
  if(!timingSafeEqual(expected,Buffer.from(input.signature.slice(7),'hex'))) return false;
  let raw:unknown;
  try { raw=JSON.parse(input.body.toString('utf8')); } catch { return false; }
  const parsed=whatsappEvent.safeParse(raw);
  if(!parsed.success) return false;
  const retention=z.coerce.number().int().min(1).max(24*30).safeParse(process.env.PRIYOPET_SQL_INBOUND_RETENTION_HOURS);
  const capture=process.env.PRIYOPET_SQL_CAPTURE_INBOUND_APPROVED==='1'&&retention.success;
  await repository.transact(async tx=>{
    const {db}=tx;
    for(const entry of parsed.data.entry) for(const change of entry.changes) {
      const value=change.value;
      if(value.metadata.phone_number_id!==input.configuredPhoneId) continue;
      for(const message of value.messages??[]) {
        if(message.type!=='text'||!message.text||!/^8801[3-9]\d{8}$/.test(message.from)) continue;
        const digest=hashToken('whatsapp:+'+message.from);
        await db.execute(sql`SELECT pg_advisory_xact_lock(30915,hashtext(${digest}))`);
        const body=message.text.body.trim();
        if(body.toUpperCase()==='STOP') {
          await db.execute(sql`INSERT INTO priyopet_workspace.channel_suppressions(channel,destination_digest,reason)
            VALUES ('whatsapp',${digest},'opt_out') ON CONFLICT DO NOTHING`);
          continue;
        }
        if(!capture||!retention.success||!message.id||!message.timestamp||!/^\d{10}$/.test(message.timestamp)||!body||body.length>2000)continue;
        const seconds=Number(message.timestamp);
        await db.execute(sql`INSERT INTO priyopet_workspace.inbound_messages(provider_id,client_id,destination_digest,body,received_at,expires_at)
          SELECT ${message.id},c.id,${digest},${body},to_timestamp(${seconds}),to_timestamp(${seconds})+make_interval(hours=>${retention.data})
          FROM priyopet_workspace.clients c WHERE coalesce(c.whatsapp_phone,c.phone)=${'+'+message.from} AND c.archived_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM priyopet_workspace.clients duplicate WHERE duplicate.id<>c.id
            AND coalesce(duplicate.whatsapp_phone,duplicate.phone)=${'+'+message.from} AND duplicate.archived_at IS NULL)
          AND to_timestamp(${seconds})<=now() AND to_timestamp(${seconds})+make_interval(hours=>${retention.data})>now()
          ON CONFLICT(provider_id) DO NOTHING`);
      }
      for(const status of value.statuses??[]) {
        if(!status.id||!['sent','delivered','read','failed'].includes(status.status)) continue;
        await db.execute(sql`SELECT pg_advisory_xact_lock(30917,hashtext(${'whatsapp:'+status.id}))`);
        await db.execute(sql`INSERT INTO priyopet_workspace.provider_delivery_events(channel,provider_reference,status)
          VALUES ('whatsapp',${status.id},${status.status}) ON CONFLICT DO NOTHING`);
        await reconcileProviderDelivery(tx,'whatsapp',status.id);
      }
    }
  });
  return true;
}

export type WhatsAppReceiver={phoneNumberId:string;webhookSecret:string;verifyToken:string};

export function mountWhatsAppReceiver(app:Express,repository:CommerceRepository,config:WhatsAppReceiver) {
  if(!/^\d{6,32}$/.test(config.phoneNumberId)||config.webhookSecret.length<16||config.verifyToken.length<24)
    throw new Error('Invalid approved WhatsApp receiver configuration');
  const path='/api/providers/whatsapp/webhook';
  const proof=(value:string)=>createHash('sha256').update(value).digest();
  app.get(path,(req,res)=>{
    const input=whatsappVerification.safeParse(req.query);
    if(!input.success||!timingSafeEqual(proof(input.data['hub.verify_token']),proof(config.verifyToken))){
      res.sendStatus(403);return;
    }
    res.type('text/plain').send(input.data['hub.challenge']);
  });
  app.post(path,express.raw({type:'application/json',limit:'256kb',inflate:false}),async (req,res,next)=>{
    if(!Buffer.isBuffer(req.body)){res.sendStatus(415);return;}
    try {
      const accepted=await recordWhatsAppCallback(repository,{body:req.body,signature:req.get('x-hub-signature-256')??'',
        webhookSecret:config.webhookSecret,configuredPhoneId:config.phoneNumberId});
      res.sendStatus(accepted?204:403);
    } catch (error) { next(error); }
  });
}

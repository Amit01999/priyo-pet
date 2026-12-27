import { z } from 'zod';
import { openPostgres } from '../src/db/postgres/client.js';
import { postgresCommerceRepository } from '../src/db/postgres/commerce/repository.js';
import { runWorkspaceDispatchBatch, type MessageTransport } from '../src/db/postgres/application/business.js';
import { configureMessageTransport } from '../src/db/postgres/application/messageTransports.js';
import { bdDestination,localSmsGateway } from '../src/db/postgres/application/smsGateway.js';
import { recordAutomation,runScheduledWorkspaceWork } from '../src/db/postgres/application/automation.js';
import {setTimeout as pause} from 'node:timers/promises';

const secret=z.string().min(1);
const email=z.string().email();
const channels=z.enum(['email','sms','whatsapp']);

function readSandbox() {
  const selected=channels.array().min(1).parse(process.env.PRIYOPET_SQL_SANDBOX_CHANNELS?.split(','));
  if(selected.includes('sms')&&process.env.PRIYOPET_SQL_SANDBOX_SMS_APPROVED!=='1')throw new Error('Approve the local SMS sandbox first');
  const sms=selected.includes('sms')?localSmsGateway({
    origin:secret.parse(process.env.PRIYOPET_SQL_SANDBOX_SMS_ORIGIN),
    token:secret.parse(process.env.PRIYOPET_SQL_SANDBOX_SMS_TOKEN),
  }):undefined;
  const smsDestinations=bdDestination.array().max(25).parse(process.env.PRIYOPET_SQL_SANDBOX_SMS_RECIPIENTS?.split(',')??[]);
  if(sms&&!smsDestinations.length)throw new Error('Provide separately authorized local SMS fixture destinations');
  const smtp=selected.includes('email')?z.object({
    host:z.literal('127.0.0.1'),port:z.coerce.number().int().min(1).max(65535),user:secret,password:secret,sender:email,subject:secret,
  }).parse({
    host:process.env.PRIYOPET_SQL_SANDBOX_SMTP_HOST,port:process.env.PRIYOPET_SQL_SANDBOX_SMTP_PORT,
    user:process.env.PRIYOPET_SQL_SANDBOX_SMTP_USER,password:process.env.PRIYOPET_SQL_SANDBOX_SMTP_PASSWORD,
    sender:process.env.PRIYOPET_SQL_SANDBOX_SMTP_SENDER,subject:process.env.PRIYOPET_SQL_SANDBOX_SMTP_SUBJECT,
  }):undefined;
  const whatsapp=selected.includes('whatsapp')?z.object({
    version:secret,phoneNumberId:secret,accessToken:secret,locales:z.object({'en-BD':secret,'bn-BD':secret}),
  }).parse({
    version:process.env.PRIYOPET_SQL_SANDBOX_META_VERSION,phoneNumberId:process.env.PRIYOPET_SQL_SANDBOX_META_PHONE_ID,
    accessToken:process.env.PRIYOPET_SQL_SANDBOX_META_TOKEN,
    locales:{'bn-BD':process.env.PRIYOPET_SQL_SANDBOX_META_BN_LOCALE,'en-BD':process.env.PRIYOPET_SQL_SANDBOX_META_EN_LOCALE},
  }):undefined;
  const testDestinations=z.array(z.string().regex(/^\+8801[3-9]\d{8}$/)).max(25)
    .parse(process.env.PRIYOPET_SQL_SANDBOX_META_RECIPIENTS?.split(',')??[]);
  if(whatsapp&&!testDestinations.length)throw new Error('Provide separately authorized Meta sandbox destinations');
  const adapters=configureMessageTransport({email:smtp,whatsapp,sms});
  const transport:MessageTransport={send(input){
    if(input.channel==='email'&&smtp&&input.destination.toLowerCase().endsWith('@example.test'))return adapters.send(input);
    if(input.channel==='whatsapp'&&whatsapp&&testDestinations.includes(input.destination))return adapters.send(input);
    if(input.channel==='sms'&&sms&&smsDestinations.includes(input.destination))return adapters.send(input);
    return Promise.resolve({status:'failed'});
  }};
  const callbackDelaySeconds=z.coerce.number().int().min(60).max(3600).optional()
    .parse(process.env.PRIYOPET_SQL_SANDBOX_CALLBACK_FALLBACK_SECONDS);
  const fallbackValue=process.env.PRIYOPET_SQL_SANDBOX_FALLBACK_ORDER;
  const fallbackOrder=fallbackValue?channels.exclude(['whatsapp']).array().max(2).parse(fallbackValue.split(',')):smtp?['email'] as const:[];
  if(fallbackOrder.some(channel=>!selected.includes(channel)))throw new Error('Each fallback channel must be approved for this sandbox');
  return {transport,fallbackOrder,channels:selected,callbackDelaySeconds};
}

async function main() {
  if(process.env.NODE_ENV==='production'||process.env.PRIYOPET_SQL_ISOLATED!=='1')throw new Error('Use the local workspace environment');
  const mode=z.enum(['dispatch','schedule','watch']).default('dispatch').parse(process.argv[2]);
  if(mode!=='dispatch'&&process.env.PRIYOPET_SQL_BACKGROUND_APPROVED!=='1')throw new Error('Local background scheduling is disabled');
  const outbound=process.env.PRIYOPET_SQL_SANDBOX_TRANSPORT_APPROVED==='1'&&process.env.PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED==='1';
  if(mode==='dispatch'&&!outbound)throw new Error('Dispatch requires a separately authorized sandbox');
  const config=outbound&&mode!=='schedule'?readSandbox():null;
  const seconds=z.coerce.number().int().min(5).max(300).default(30).parse(process.env.PRIYOPET_SQL_WORKER_INTERVAL_SECONDS);
  const {pool,close}=await openPostgres('dev');
  const stop=new AbortController();
  const interrupt=()=>stop.abort();
  process.once('SIGINT',interrupt);
  process.once('SIGTERM',interrupt);
  try {
    const repository=postgresCommerceRepository(pool);
    do {
      const outcomes=mode==='dispatch'?[]:await runScheduledWorkspaceWork(repository);
      if(config)outcomes.push(await recordAutomation(repository,'sandbox_dispatch',()=>
        runWorkspaceDispatchBatch(repository,config.transport,config)));
      if(mode!=='watch'||outcomes.some(result=>result.failed))console.info(JSON.stringify({outcomes}));
      if(mode==='watch'&&!stop.signal.aborted)await pause(seconds*1000,undefined,{signal:stop.signal}).catch(error=>{
        if(!stop.signal.aborted)throw error;
      });
    } while(mode==='watch'&&!stop.signal.aborted);
  } finally {
    process.removeListener('SIGINT',interrupt);
    process.removeListener('SIGTERM',interrupt);
    await close();
  }
}

void main().catch(()=>{
  console.error('Workspace sandbox dispatch stopped. Check the approved local configuration and workspace migrations.');
  process.exitCode=1;
});

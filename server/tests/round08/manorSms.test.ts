import {expect,it,vi} from 'vitest';
import {manorSms} from '../../src/db/postgres/application/manorSms.js';
import {configuredVercelProviders} from '../../src/db/postgres/application/vercelProviders.js';
import {saveSmsEvents,smsEvents} from '../../src/db/postgres/application/smsEvents.js';

const env={PRIYOPET_MANOR_ORIGIN:'https://sms.example.test:8443',PRIYOPET_MANOR_API_KEY:'synthetic',
  PRIYOPET_MANOR_SECRET_KEY:'fixture',PRIYOPET_PROVIDER_CHANNELS_APPROVED:'1',PRIYOPET_PROVIDER_CHANNELS:'sms',
  PRIYOPET_SMS_PROVIDER:'manor',PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED:'1'};
const input={channel:'sms',destination:'+8801712345678',body:'বাংলা test',locale:'bn-BD',template:'sms_order_update',idempotencyKey:'test'} as const;

it('submits only the Manor JSON contract and distinguishes acceptance from confirmation',async()=>{
  const request=vi.fn(async (_url:URL,_options:RequestInit)=>Response.json({Status:'0',Text:'ACCEPTD',Message_ID:'123'}));
  const transport=manorSms(env,request as unknown as typeof fetch);
  expect(await transport.send(input)).toEqual({status:'sent',reference:'123'});
  const [url,options]=request.mock.calls[0];
  expect(url.href).toBe(env.PRIYOPET_MANOR_ORIGIN+'/sendtext');
  expect(options).toMatchObject({method:'POST',redirect:'error'});
  expect(JSON.parse(String(options.body))).toEqual({apikey:'synthetic',secretkey:'fixture',callerID:'8809644952017',
    toUser:'8801712345678',messageContent:input.body});
  await transport.send({...input,destination:'bad'});
  await transport.send({...input,document:{filename:'a',content:Buffer.from('a')}});
  expect(request).toHaveBeenCalledTimes(1);
});

it('does not resend ambiguous submissions, retries explicit throttling only',async()=>{
  for(const request of [async()=>{throw Error('timeout');},async()=>Response.json({Status:'0'}),async()=>Response.json({Status:'137'},{status:503})])
    expect(await manorSms(env,request).send(input)).toEqual({status:'uncertain'});
  expect(await manorSms(env,async()=>Response.json({Status:'137'})).send(input)).toEqual({status:'failed',retryable:true});
});

it('requires live environment and approval independently of event switches',()=>{
  expect(configuredVercelProviders(env,false)).toBeUndefined();
  expect(configuredVercelProviders({...env,PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED:'0'},true)?.dispatch).toBeUndefined();
  expect(configuredVercelProviders(env,true)?.dispatch).toBeUndefined();
  expect(configuredVercelProviders({...env,PRIYOPET_MANOR_LIVE_APPROVED:'1'},true)?.dispatch?.policy.manorEvents).toBe(true);
  expect(()=>manorSms({...env,PRIYOPET_MANOR_ORIGIN:'http://sms.example.test'})).toThrow();
  expect(saveSmsEvents.safeParse({revision:0,enabled:[...smsEvents]}).success).toBe(true);
  expect(saveSmsEvents.safeParse({revision:0,enabled:['all']}).success).toBe(false);
});

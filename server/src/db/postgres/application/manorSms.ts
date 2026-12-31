import {z} from 'zod';
import type {MessageTransport} from './business.js';
import {bdDestination} from './smsGateway.js';

// Priyo_Pet is the merchant's Manor account label. Manor authenticates POST /sendtext
// with two separate keys and identifies the non-masking sender with callerID.
export function manorSms(env:NodeJS.ProcessEnv, request:typeof fetch=fetch):MessageTransport {
  const base=new URL(z.string().url().parse(env.PRIYOPET_MANOR_ORIGIN));
  if(base.protocol!=='https:'||base.origin!==env.PRIYOPET_MANOR_ORIGIN)throw Error('Manor requires a dedicated HTTPS origin');
  const apikey=z.string().trim().min(1).parse(env.PRIYOPET_MANOR_API_KEY);
  const secretkey=z.string().trim().min(1).parse(env.PRIYOPET_MANOR_SECRET_KEY);
  const endpoint=new URL('/sendtext',base);
  return {async send(input){
    if(input.channel!=='sms'||input.document||!bdDestination.safeParse(input.destination).success)return {status:'failed'};
    try{
      const response=await request(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify({apikey,secretkey,callerID:'8809644952017',
          toUser:input.destination.slice(1),messageContent:input.body})});
      const data=z.object({Status:z.union([z.string(),z.number()]),Text:z.string().optional(),
        Message_ID:z.string().optional()}).parse(await response.json());
      if(response.ok&&String(data?.Status)==='0'&&data.Text==='ACCEPTD'&&typeof data.Message_ID==='string'&&/^\d{1,100}$/.test(data.Message_ID))
        return {status:'sent',reference:data.Message_ID};
      if(response.status<500&&['1','108','109','114','136','137','151','170','5400'].includes(String(data?.Status)))
        return {status:'failed',retryable:String(data.Status)==='137'};
    }catch{/* The provider may have accepted the request before the disconnect. */}
    return {status:'uncertain'};
  }};
}

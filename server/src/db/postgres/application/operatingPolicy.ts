import type { Express } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { Forbidden } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';
import { auditWorkspace,readWorkspaceRecord,saveWorkspaceRecord,type WorkspaceHandler } from './workspaceSupport.js';

const channels=['email','sms','whatsapp'] as const;
const policy=z.object({
  invoicePrefix:z.string().trim().regex(/^[A-Z][A-Z0-9]{0,9}$/),
  invoicePrint:z.enum(['a4','thermal']),
  maximumDiscountBps:z.number().int().min(0).max(10000).nullable(),
  maximumRefundMinor:z.string().regex(/^(?:0|[1-9]\d{0,13})$/).nullable(),
  expiryAlertDays:z.number().int().min(60).max(365),
  allowOnlineRegistration:z.boolean(),
  notificationChannels:z.object({email:z.boolean(),sms:z.boolean(),whatsapp:z.boolean()}).strict(),
}).strict();
export const saveOperatingPolicy=z.object({revision:z.number().int().nonnegative(),value:policy}).strict();
const defaults:z.infer<typeof policy>={invoicePrefix:'CL',invoicePrint:'a4',maximumDiscountBps:null,maximumRefundMinor:null,
  expiryAlertDays:60,allowOnlineRegistration:true,notificationChannels:{email:true,sms:true,whatsapp:true}};
const key='operating_policy';
export const readOperatingPolicy=(tx:Scope)=>readWorkspaceRecord(tx,key,policy,defaults);

export async function readDispatchPolicy(tx:Scope) {
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,25)`);
  return (await readOperatingPolicy(tx)).value.notificationChannels;
}

export function mountOperatingPolicy(app:Express,api:string,handle:WorkspaceHandler,
  deliveryChannels:readonly (typeof channels)[number][] = []) {
  const path=api+'/settings/operating-policy';
  const admins=['admin','superadmin'] as const;
  const deliveryConfigured={email:deliveryChannels.includes('email'),sms:deliveryChannels.includes('sms'),
    whatsapp:deliveryChannels.includes('whatsapp')};
  app.get(path,handle(admins,async ({tx})=>({...await readOperatingPolicy(tx),deliveryConfigured})));
  app.patch(path,handle(admins,async ctx=>{
    const input=saveOperatingPolicy.parse(ctx.req.body);
    await ctx.tx.db.execute(sql`SELECT pg_advisory_xact_lock(30901,25)`);
    const current=await readOperatingPolicy(ctx.tx);
    const old=current.value;
    const next=input.value;
    if(ctx.role!=='superadmin'&&(old.invoicePrefix!==next.invoicePrefix||old.maximumDiscountBps!==next.maximumDiscountBps||
      old.maximumRefundMinor!==next.maximumRefundMinor||channels.some(channel=>old.notificationChannels[channel]!==next.notificationChannels[channel])))
      throw Forbidden('Only a superadmin can change financial limits or notification availability');
    const saved=await saveWorkspaceRecord(ctx,key,input.revision,next);
    await auditWorkspace(ctx,'operating_policy.updated','workspace',undefined,{before:{...old,revision:current.revision},after:{...saved.value,revision:saved.revision}});
    return {...saved,deliveryConfigured};
  }));
}

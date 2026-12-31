import { z } from 'zod';
import { configureMessageTransport } from './messageTransports.js';
import { managedSmsGateway } from './smsGateway.js';
import { manorSms } from './manorSms.js';

const channel = z.enum(['whatsapp','email','sms']);
const token = z.string().min(24);
const address = z.string().email();
const node = z.string().regex(/^[a-z\d.-]+\.[a-z]{2,}$/i);

export function configuredVercelProviders(env: NodeJS.ProcessEnv, production: boolean) {
  if (!production || env.PRIYOPET_PROVIDER_CHANNELS_APPROVED !== '1') return;
  const manor = env.PRIYOPET_SMS_PROVIDER === 'manor';
  const selected = channel.array().min(1).parse(env.PRIYOPET_PROVIDER_CHANNELS?.split(','))
    .filter(name=>name!=='sms'||!manor||env.PRIYOPET_MANOR_LIVE_APPROVED==='1');
  if (!selected.length) return;
  const outbound = env.PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED === '1';
  const inbound = env.PRIYOPET_PROVIDER_WEBHOOKS_APPROVED === '1';
  const email = outbound && selected.includes('email') ? {
    host: node.parse(env.PRIYOPET_SMTP_HOST),
    port: z.coerce.number().int().min(1).max(65535).parse(env.PRIYOPET_SMTP_PORT),
    user: z.string().min(1).parse(env.PRIYOPET_SMTP_USER),
    password: token.parse(env.PRIYOPET_SMTP_PASSWORD),
    sender: address.parse(env.PRIYOPET_SMTP_FROM),
    subject: z.string().min(1).max(100).parse(env.PRIYOPET_SMTP_SUBJECT),
  } : undefined;
  const phoneNumberId = (outbound || inbound) && selected.includes('whatsapp')
    ? z.string().regex(/^\d{6,32}$/).parse(env.PRIYOPET_META_PHONE_ID) : undefined;
  const whatsapp = phoneNumberId && outbound ? {
    phoneNumberId, version: z.string().regex(/^v\d+\.\d+$/).parse(env.PRIYOPET_META_VERSION),
    accessToken: token.parse(env.PRIYOPET_META_TOKEN),
    locales: {
      'en-BD': z.string().regex(/^[a-z]{2}(?:_[A-Z]{2})?$/).parse(env.PRIYOPET_META_EN_LOCALE),
      'bn-BD': z.string().regex(/^[a-z]{2}(?:_[A-Z]{2})?$/).parse(env.PRIYOPET_META_BN_LOCALE),
    },
  } : undefined;
  const whatsappReceiver = phoneNumberId && inbound ? {
    phoneNumberId,
    webhookSecret: token.parse(env.PRIYOPET_META_WEBHOOK_SECRET),
    verifyToken: token.parse(env.PRIYOPET_META_VERIFY_TOKEN),
  } : undefined;
  const sms = outbound && selected.includes('sms') ? manor ? manorSms(env) : managedSmsGateway({
    origin: z.string().url().parse(env.PRIYOPET_SMS_BRIDGE_ORIGIN), token: token.parse(env.PRIYOPET_SMS_BRIDGE_TOKEN),
  }) : undefined;
  const smsReceiverSecret = inbound && !manor && selected.includes('sms') ?
    z.string().min(32).parse(env.PRIYOPET_SMS_WEBHOOK_SECRET) : undefined;
  // A generic channel fallback must not bypass the Manor event switches.
  const fallbackOrder = env.PRIYOPET_PROVIDER_FALLBACK_ORDER
    ? channel.exclude(['whatsapp']).array().max(2).parse(env.PRIYOPET_PROVIDER_FALLBACK_ORDER.split(','))
      .filter(name=>!manor||name!=='sms') : [];
  if (fallbackOrder.some(option => !selected.includes(option))) throw new Error('Fallback must use approved channels');
  const callbackDelaySeconds = z.coerce.number().int().min(60).max(3600).optional()
    .parse(env.PRIYOPET_PROVIDER_CALLBACK_FALLBACK_SECONDS);
  return {
    whatsappReceiver, smsReceiverSecret,
    dispatch: outbound ? {
      transport: configureMessageTransport({ email, whatsapp, sms }),
      policy: { channels: selected, fallbackOrder, callbackDelaySeconds, manorEvents: manor && !!sms },
    } : undefined,
  };
}

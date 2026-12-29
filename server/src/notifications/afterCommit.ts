import { logger } from '../utils/logger.js';

const transportCodes=new Set(['EAUTH','ECONNECTION','EDNS','EENVELOPE','EMESSAGE','ESOCKET','ETIMEDOUT','EPROTOCOL']);
/** A provider error can echo addresses, credentials or message content. Keep only fixed categories. */
export function notificationFailure(error:unknown) {
  const input=error&&typeof error==='object'?error as {code?:unknown;responseCode?:unknown}:{};
  const category=typeof input.code==='string'&&transportCodes.has(input.code)?input.code:'NOTIFICATION_FAILED';
  const responseCode=input.responseCode;
  return typeof responseCode==='number'&&Number.isInteger(responseCode)&&responseCode>=400&&responseCode<=599?
    {category,responseCode}:{category};
}

/** A provider or recipient lookup failure cannot undo a committed business decision. */
export async function notifyAfterCommit(event: string, recordId: string, send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (error) {
    logger.error('Post-commit notification failed', {
      event, recordId, ...notificationFailure(error),
    });
  }
}

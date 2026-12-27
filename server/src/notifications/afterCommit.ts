import { logger } from '../utils/logger.js';

/** A provider or recipient lookup failure cannot undo a committed business decision. */
export async function notifyAfterCommit(event: string, recordId: string, send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (error) {
    logger.error('Post-commit notification failed', {
      event, recordId, error: error instanceof Error ? error.message : String(error),
    });
  }
}

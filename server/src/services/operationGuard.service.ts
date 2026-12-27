import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { OperationGuard } from '../models/OperationGuard.model.js';
import { AppError } from '../errors/AppError.js';
import { Conflict } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';

/** The unique key serializes separate collections on standalone MongoDB. An unknown
 * write outcome deliberately retains the guard until an operator reconciles it. */
export async function withOperationGuard<T>(key: string, run: () => Promise<T>): Promise<T> {
  const owner = randomUUID();
  const deadline = Date.now() + 2500;
  for (;;) {
    try {
      await OperationGuard.create({ _id: key, owner, startedAt: new Date() });
      break;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      if (Date.now() >= deadline) throw Conflict('An update is in progress. Please retry shortly.', ERROR_CODES.WORKFLOW_CONFLICT);
      await setTimeout(35);
    }
  }

  let result: T;
  try {
    result = await run();
  } catch (error) {
    if ((error instanceof AppError && error.statusCode < 500) || (error as { code?: number }).code === 11000) {
      await OperationGuard.deleteOne({ _id: key, owner });
    }
    throw error;
  }
  await OperationGuard.deleteOne({ _id: key, owner });
  return result;
}

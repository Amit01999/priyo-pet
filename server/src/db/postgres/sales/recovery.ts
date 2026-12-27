import { and, eq, isNotNull } from 'drizzle-orm';
import { ERROR_CODES } from '../../../config/constants.js';
import { Conflict, NotFound } from '../../../errors/httpErrors.js';
import type { Scope } from '../commerce/repository.js';

export function orderPublicId(value: string, message = 'Order not found') {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw NotFound(message);
  return value.toLowerCase();
}

export function heldCheckout({ s }: Scope, owner?: string) {
  return and(eq(s.attempts.state, 'Held'), owner ? eq(s.attempts.owner, owner) : undefined);
}

export async function hasPendingCheckout(tx: Scope, owner: string) {
  return (await tx.db.$count(tx.s.attempts, heldCheckout(tx, owner))) > 0;
}

export function staffRecoveryFilter(tx: Scope) {
  return and(heldCheckout(tx), isNotNull(tx.s.attempts.legacyId));
}

export function unavailableAttempt(state: 'Held' | 'Aborted') {
  return state === 'Held'
    ? Conflict('An earlier checkout is awaiting reconciliation', ERROR_CODES.CHECKOUT_IN_PROGRESS)
    : Conflict('This historical checkout could not be published', ERROR_CODES.OUT_OF_STOCK);
}

import { Admin } from '../models/Admin.model.js';
import { Customer } from '../models/Customer.model.js';
import type { Identity } from './session.service.js';

type AccountUpdate = {
  $set?: { isActive: boolean };
  $inc?: { sessionGeneration: number };
};

function updateAccount(identity: Identity, accountId: string, update: AccountUpdate) {
  const filter = { _id: accountId };
  return identity === 'admin' ? Admin.updateOne(filter, update).exec() : Customer.updateOne(filter, update).exec();
}

export async function setAccountActive(identity: Identity, accountId: string, isActive: boolean): Promise<boolean> {
  const result = await updateAccount(
    identity,
    accountId,
    isActive
      ? { $set: { isActive: true } }
      : { $set: { isActive: false }, $inc: { sessionGeneration: 1 } }
  );
  return result.matchedCount === 1;
}

export async function invalidateAccountSessions(identity: Identity, accountId: string): Promise<boolean> {
  const result = await updateAccount(identity, accountId, { $inc: { sessionGeneration: 1 } });
  return result.matchedCount === 1;
}

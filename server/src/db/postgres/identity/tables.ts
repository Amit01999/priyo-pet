import { defineIdentityTables } from './schema.js';
export const { schema, accounts, credentials, sessions, factors, challenges, recoveryCodes, audit } =
  defineIdentityTables();

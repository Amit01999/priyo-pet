import { and, eq, isNull, ne } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { runPostgresTransaction } from '../transaction.js';
import { defineIdentityTables, type IdentityTables } from './schema.js';

export type Account = IdentityTables['accounts']['$inferSelect'];
export type Realm = Account['realm'];
export type AccountKey = { realm: Realm; publicId: string };
export type AccountInsert = IdentityTables['accounts']['$inferInsert'];
export type Session = IdentityTables['sessions']['$inferSelect'];
export type Factor = IdentityTables['factors']['$inferSelect'];
export type AuditEntry = IdentityTables['audit']['$inferInsert'];

function scope(db: NodePgDatabase, t: IdentityTables) {
  return {
    async findAccount(key: AccountKey, lock = false) {
      const query = db
        .select()
        .from(t.accounts)
        .where(and(eq(t.accounts.realm, key.realm), eq(t.accounts.publicId, key.publicId)));
      const [row] = await (lock ? query.for('update') : query);
      return row;
    },
    async findEmail(realm: Realm, email: string) {
      const [row] = await db
        .select({ account: t.accounts, hash: t.credentials.hash })
        .from(t.accounts)
        .innerJoin(t.credentials, eq(t.credentials.accountId, t.accounts.id))
        .where(and(eq(t.accounts.realm, realm), eq(t.accounts.email, email)));
      return row;
    },
    async createAccount(input: AccountInsert, hash: string) {
      const [account] = await db.insert(t.accounts).values(input).returning();
      await db.insert(t.credentials).values({ accountId: account.id, hash, createdBy: account.createdBy });
      return account;
    },
    async importAccount(input: AccountInsert, hash: string) {
      const [account] = await db
        .insert(t.accounts)
        .values(input)
        .onConflictDoNothing({ target: [t.accounts.realm, t.accounts.publicId] })
        .returning();
      if (account) await db.insert(t.credentials).values({ accountId: account.id, hash });
      return account;
    },
    async readHash(accountId: string) {
      const [row] = await db
        .select({ hash: t.credentials.hash })
        .from(t.credentials)
        .where(eq(t.credentials.accountId, accountId));
      return row?.hash;
    },
    async changeHash(accountId: string, hash: string, now: Date) {
      await db
        .update(t.credentials)
        .set({ hash, updatedAt: now })
        .where(eq(t.credentials.accountId, accountId));
    },
    async updateAccount(
      id: string,
      patch: Partial<
        Pick<Account, 'active' | 'generation' | 'mfaRequired' | 'mfaFailures' | 'mfaWindowEndsAt' | 'staffRole'>
      >,
      now: Date,
    ) {
      const [account] = await db
        .update(t.accounts)
        .set({ ...patch, updatedAt: now })
        .where(eq(t.accounts.id, id))
        .returning();
      return account;
    },
    async createSession(row: IdentityTables['sessions']['$inferInsert']) {
      await db.insert(t.sessions).values(row);
    },
    async findSession(id: string) {
      const [row] = await db
        .select({ account: t.accounts, session: t.sessions })
        .from(t.sessions)
        .innerJoin(t.accounts, eq(t.sessions.accountId, t.accounts.id))
        .where(eq(t.sessions.id, id));
      return row;
    },
    async updateSession(
      id: string,
      patch: Partial<Pick<Session, 'tokenHash' | 'expiresAt' | 'retired' | 'revokedAt'>>,
      now: Date,
    ) {
      await db
        .update(t.sessions)
        .set({ ...patch, updatedAt: now })
        .where(eq(t.sessions.id, id));
    },
    async invalidate(account: Account, now: Date, patch: { active?: boolean; mfaRequired?: boolean; staffRole?: Account['staffRole'] } = {}) {
      const updated = await this.updateAccount(
        account.id,
        { ...patch, generation: account.generation + 1 },
        now,
      );
      await db
        .update(t.sessions)
        .set({ revokedAt: now, updatedAt: now })
        .where(and(eq(t.sessions.accountId, account.id), isNull(t.sessions.revokedAt)));
      await db
        .update(t.challenges)
        .set({ consumedAt: now, updatedAt: now })
        .where(and(eq(t.challenges.accountId, account.id), isNull(t.challenges.consumedAt)));
      return updated;
    },
    async currentFactor(accountId: string) {
      const [row] = await db
        .select()
        .from(t.factors)
        .where(and(eq(t.factors.accountId, accountId), ne(t.factors.status, 'revoked')));
      return row;
    },
    async createFactor(row: IdentityTables['factors']['$inferInsert']) {
      const [factor] = await db.insert(t.factors).values(row).returning();
      return factor;
    },
    async updateFactor(
      id: string,
      patch: Partial<
        Pick<Factor, 'status' | 'sealedSecret' | 'enrollmentHash' | 'enrollmentExpiresAt' | 'lastStep'>
      >,
      now: Date,
    ) {
      await db
        .update(t.factors)
        .set({ ...patch, updatedAt: now })
        .where(eq(t.factors.id, id));
    },
    async findChallenge(id: string) {
      const [row] = await db
        .select({ challenge: t.challenges, account: t.accounts })
        .from(t.challenges)
        .innerJoin(t.accounts, eq(t.challenges.accountId, t.accounts.id))
        .where(eq(t.challenges.id, id));
      return row;
    },
    async createChallenge(row: IdentityTables['challenges']['$inferInsert']) {
      await db.insert(t.challenges).values(row);
    },
    async consumeChallenge(id: string, now: Date) {
      await db.update(t.challenges).set({ consumedAt: now, updatedAt: now }).where(eq(t.challenges.id, id));
    },
    async createRecoveryCodes(factorId: string, digests: string[]) {
      await db.insert(t.recoveryCodes).values(digests.map((digest) => ({ factorId, digest })));
    },
    async consumeRecoveryCode(factorId: string, digest: string, now: Date) {
      const [row] = await db
        .update(t.recoveryCodes)
        .set({ usedAt: now, updatedAt: now })
        .where(
          and(
            eq(t.recoveryCodes.factorId, factorId),
            eq(t.recoveryCodes.digest, digest),
            isNull(t.recoveryCodes.usedAt),
          ),
        )
        .returning({ id: t.recoveryCodes.id });
      return Boolean(row);
    },
    async audit(row: AuditEntry) {
      await db.insert(t.audit).values(row);
    },
  };
}

export type IdentityTransaction = ReturnType<typeof scope>;
export interface IdentityRepository {
  read: Pick<IdentityTransaction, 'findAccount' | 'findEmail' | 'findSession' | 'findChallenge' | 'readHash'>;
  transaction<T>(work: (tx: IdentityTransaction) => Promise<T>): Promise<T>;
}

export function createPostgresIdentityRepository(
  pool: Pool,
  tables = defineIdentityTables(),
): IdentityRepository {
  return {
    read: scope(drizzle(pool), tables),
    transaction: (work) => runPostgresTransaction(pool, ({ db }) => work(scope(db, tables))),
  };
}

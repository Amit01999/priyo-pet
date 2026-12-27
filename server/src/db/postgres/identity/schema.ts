import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const date = (name: string) => timestamp(name, { withTimezone: true });
const timestamps = () => ({
  createdAt: date('created_at').notNull().defaultNow(),
  updatedAt: date('updated_at').notNull().defaultNow(),
});

export const identitySchemaName = 'priyopet_identity';

export function defineIdentityTables(namespace = identitySchemaName) {
  const schema = pgSchema(namespace);
  const accounts = schema.table(
    'accounts',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      realm: text('realm', { enum: ['customer', 'staff'] }).notNull(),
      staffRole: text('staff_role', { enum: ['admin', 'superadmin', 'doctor', 'receptionist', 'manager'] }),
      publicId: text('public_id').notNull(),
      legacyId: text('legacy_id'),
      name: text('name').notNull(),
      email: text('email').notNull(),
      phone: text('phone'),
      address: text('address'),
      district: text('district'),
      preferredLocale: text('preferred_locale', { enum: ['en-BD', 'bn-BD'] }),
      active: boolean('active').notNull().default(true),
      generation: integer('generation').notNull().default(0),
      mfaRequired: boolean('mfa_required').notNull().default(false),
      mfaFailures: integer('mfa_failures').notNull().default(0),
      mfaWindowEndsAt: date('mfa_window_ends_at'),
      archivedAt: date('archived_at'),
      createdBy: uuid('created_by').references((): AnyPgColumn => accounts.id),
      ...timestamps(),
    },
    (t) => [
      uniqueIndex('identity_realm_email_ux').on(t.realm, t.email),
      uniqueIndex('identity_realm_public_ux').on(t.realm, t.publicId),
      uniqueIndex('identity_realm_legacy_ux')
        .on(t.realm, t.legacyId)
        .where(sql`${t.legacyId} IS NOT NULL`),
      check(
        'identity_realm_role_ck',
        sql`(${t.realm} = 'customer' AND ${t.staffRole} IS NULL AND NOT ${t.mfaRequired}) OR
      (${t.realm} = 'staff' AND ${t.staffRole} IS NOT NULL AND ${t.staffRole} IN ('admin','superadmin','doctor','receptionist','manager'))`,
      ),
      check(
        'identity_public_format_ck',
        sql`${t.publicId} ~ '^[a-f0-9]{24}$' AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId})`,
      ),
      check(
        'identity_canonical_email_ck',
        sql`${t.email} = lower(btrim(${t.email})) AND length(${t.email}) BETWEEN 1 AND 254`,
      ),
      check(
        'identity_account_state_ck',
        sql`${t.generation} >= 0 AND ${t.mfaFailures} >= 0 AND (${t.archivedAt} IS NULL OR NOT ${t.active})`,
      ),
      check(
        'identity_locale_ck',
        sql`${t.preferredLocale} IS NULL OR ${t.preferredLocale} IN ('en-BD','bn-BD')`,
      ),
    ],
  );

  const credentials = schema.table(
    'password_credentials',
    {
      accountId: uuid('account_id')
        .primaryKey()
        .references(() => accounts.id),
      hash: text('hash').notNull(),
      createdBy: uuid('created_by').references(() => accounts.id),
      ...timestamps(),
    },
    (t) => [
      check('identity_bcrypt_ck', sql`${t.hash} ~ '^[$]2[aby][$](0[4-9]|1[0-6])[$][./A-Za-z0-9]{53}$'`),
    ],
  );

  const sessions = schema.table(
    'sessions',
    {
      id: text('id').primaryKey(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => accounts.id),
      generation: integer('generation').notNull(),
      tokenHash: text('token_hash').notNull(),
      retired: jsonb('retired').$type<{ digest: string; at: number }[]>().notNull().default([]),
      expiresAt: date('expires_at').notNull(),
      revokedAt: date('revoked_at'),
      mfaVerified: boolean('mfa_verified').notNull().default(false),
      ...timestamps(),
    },
    (t) => [
      index('identity_sessions_live_idx')
        .on(t.accountId)
        .where(sql`${t.revokedAt} IS NULL`),
      index('identity_sessions_expiry_idx').on(t.expiresAt),
      check(
        'identity_session_state_ck',
        sql`${t.id} ~ '^[a-f0-9]{24}$' AND ${t.generation} >= 0 AND
      ${t.tokenHash} ~ '^[a-f0-9]{64}$' AND jsonb_typeof(${t.retired}) = 'array' AND jsonb_array_length(${t.retired}) <= 32`,
      ),
    ],
  );

  const factors = schema.table(
    'mfa_factors',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => accounts.id),
      status: text('status', { enum: ['pending', 'active', 'revoked'] }).notNull(),
      generation: integer('generation').notNull(),
      sealedSecret: text('sealed_secret'),
      enrollmentHash: text('enrollment_hash'),
      enrollmentExpiresAt: date('enrollment_expires_at'),
      lastStep: integer('last_step'),
      createdBy: uuid('created_by').references(() => accounts.id),
      ...timestamps(),
    },
    (t) => [
      uniqueIndex('identity_current_factor_ux')
        .on(t.accountId)
        .where(sql`${t.status} <> 'revoked'`),
      check(
        'identity_factor_state_ck',
        sql`
      (${t.status} = 'pending' AND ${t.sealedSecret} IS NOT NULL AND ${t.enrollmentHash} IS NOT NULL AND ${t.enrollmentExpiresAt} IS NOT NULL) OR
      (${t.status} = 'active' AND ${t.sealedSecret} IS NOT NULL AND ${t.enrollmentHash} IS NULL AND ${t.enrollmentExpiresAt} IS NULL AND ${t.lastStep} IS NOT NULL) OR
      (${t.status} = 'revoked' AND ${t.sealedSecret} IS NULL AND ${t.enrollmentHash} IS NULL AND ${t.enrollmentExpiresAt} IS NULL)`,
      ),
    ],
  );

  const challenges = schema.table(
    'mfa_challenges',
    {
      id: text('id').primaryKey(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => accounts.id),
      factorId: uuid('factor_id')
        .notNull()
        .references(() => factors.id),
      generation: integer('generation').notNull(),
      expiresAt: date('expires_at').notNull(),
      consumedAt: date('consumed_at'),
      ...timestamps(),
    },
    (t) => [
      index('identity_challenge_account_idx').on(t.accountId),
      index('identity_challenge_expiry_idx').on(t.expiresAt),
      check('identity_challenge_digest_ck', sql`${t.id} ~ '^[a-f0-9]{64}$' AND ${t.generation} >= 0`),
    ],
  );

  const recoveryCodes = schema.table(
    'mfa_recovery_codes',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      factorId: uuid('factor_id')
        .notNull()
        .references(() => factors.id),
      digest: text('digest').notNull(),
      usedAt: date('used_at'),
      ...timestamps(),
    },
    (t) => [
      uniqueIndex('identity_recovery_factor_digest_ux').on(t.factorId, t.digest),
      check('identity_recovery_digest_ck', sql`${t.digest} ~ '^[a-f0-9]{64}$'`),
    ],
  );

  const audit = schema.table(
    'security_events',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      realm: text('realm', { enum: ['staff', 'customer'] }).notNull(),
      subjectId: uuid('subject_id').references(() => accounts.id),
      actorId: uuid('actor_id').references(() => accounts.id),
      actorKind: text('actor_kind', { enum: ['self', 'staff', 'system', 'anonymous'] }).notNull(),
      event: text('event', {
        enum: [
          'account.created',
          'account.activated',
          'account.deactivated',
          'login.succeeded',
          'login.failed',
          'session.revoked',
          'sessions.invalidated',
          'session.replayed',
          'password.changed',
          'mfa.pending',
          'mfa.activated',
          'mfa.reset',
          'mfa.failed',
          'mfa.recovery_used',
        ],
      }).notNull(),
      createdAt: date('created_at').notNull().defaultNow(),
    },
    (t) => [
      index('identity_audit_subject_idx').on(t.subjectId, t.createdAt),
      check(
        'identity_audit_actor_ck',
        sql`${t.realm} IN ('staff','customer') AND (
      (${t.actorKind} IN ('staff','self') AND ${t.actorId} IS NOT NULL) OR
      (${t.actorKind} IN ('anonymous','system') AND ${t.actorId} IS NULL))`,
      ),
      check(
        'identity_audit_event_ck',
        sql`${t.event} IN ('account.created','account.activated','account.deactivated',
      'login.succeeded','login.failed','session.revoked','sessions.invalidated','session.replayed','password.changed',
      'mfa.pending','mfa.activated','mfa.reset','mfa.failed','mfa.recovery_used')`,
      ),
    ],
  );

  return { schema, accounts, credentials, sessions, factors, challenges, recoveryCodes, audit };
}

export type IdentityTables = ReturnType<typeof defineIdentityTables>;

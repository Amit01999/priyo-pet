import { sql } from 'drizzle-orm';
import { bigint, check, foreignKey, index, integer, jsonb, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { accounts } from '../identity/tables.js';

const stamp = (name: string) => timestamp(name, { withTimezone: true });
export const assetStates = ['Available', 'Queued', 'Removing', 'Failed', 'Uncertain', 'Removed', 'Review'] as const;
export const assetPurposes = ['product', 'pet-photo', 'lab', 'xray', 'medical-pdf', 'consent', 'prescription', 'invoice'] as const;

export function defineAssetTables(namespace = 'priyopet_files', people = accounts) {
  const schema = pgSchema(namespace);
  const assets = schema.table('assets', {
    id: uuid('id').defaultRandom().primaryKey(), provider: text('provider').notNull(), providerKey: text('provider_key').notNull(),
    visibility: text('visibility', { enum: ['public', 'private'] }).notNull(), purpose: text('purpose', { enum: assetPurposes }).notNull(),
    state: text('state', { enum: assetStates }).notNull().default('Review'), ownership: text('ownership', { enum: ['attested', 'legacy-record', 'unverified'] }).notNull(),
    uploadedBy: uuid('uploaded_by'), ownerRealm: text('owner_realm', { enum: ['staff', 'customer'] }).notNull().default('staff'),
    legacyOperator: text('legacy_operator'), originalContentType: text('content_type'), bytes: bigint('size_bytes', { mode: 'number' }),
    version: text('object_version'), contentHash: text('content_hash'), createdAt: stamp('created_at'), updatedAt: stamp('updated_at'),
  }, (t) => [unique('files_provider_asset_uq').on(t.provider, t.providerKey),
    foreignKey({ name: 'files_staff_owner_fk', columns: [t.uploadedBy, t.ownerRealm], foreignColumns: [people.id, people.realm] }),
    index('files_asset_owner_state_ix').on(t.uploadedBy, t.state),
    check('files_asset_classification_ck', sql`${t.ownerRealm} = 'staff' AND ${t.bytes} >= 0 AND
      ((${t.visibility} = 'public') = (${t.purpose} = 'product')) AND ${t.visibility} IN ('public','private')
      AND ${t.purpose} IN ('product','pet-photo','lab','xray','medical-pdf','consent','prescription','invoice')
      AND ${t.state} IN ('Available','Queued','Removing','Failed','Uncertain','Removed','Review')
      AND ${t.ownership} IN ('attested','legacy-record','unverified') AND (${t.ownership} <> 'unverified' OR ${t.state} = 'Review')`)]);

  const urls = schema.table('asset_delivery_urls', {
    url: text('url').primaryKey(), assetId: uuid('asset_id').notNull().references(() => assets.id),
    evidence: text('evidence', { enum: ['provider', 'source-registry', 'approved-alias'] }).notNull(),
  }, (t) => [index('files_asset_url_ix').on(t.assetId)]);

  const cleanup = schema.table('asset_cleanup', {
    assetId: uuid('asset_id').primaryKey().references(() => assets.id), state: text('state', { enum: ['Queued', 'Removing', 'Failed', 'Uncertain', 'Removed'] }).notNull(),
    attempt: integer('attempt').notNull().default(0), initiatedBy: uuid('initiated_by').references(() => people.id),
    issue: text('issue'), requestedAt: stamp('requested_at').notNull(), updatedAt: stamp('updated_at').notNull(),
  }, (t) => [index('files_cleanup_state_ix').on(t.state, t.updatedAt),
    check('files_cleanup_state_ck', sql`${t.attempt} >= 0 AND ${t.state} IN ('Queued','Removing','Failed','Uncertain','Removed')`)]);

  const exceptions = schema.table('asset_reconciliation', {
    source: text('source_id').primaryKey(), assetId: uuid('asset_id').references(() => assets.id), reason: text('reason').notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull(), recordedAt: stamp('recorded_at').notNull().defaultNow(),
  });
  return { assets, urls, cleanup, exceptions };
}

export type AssetTables = ReturnType<typeof defineAssetTables>;

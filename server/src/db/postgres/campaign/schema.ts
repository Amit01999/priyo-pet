import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { APPOINTMENT_SOURCE, BOOKING_STATUS, PAYMENT_STATUS } from '../../../config/constants.js';
import type { CreateAppointmentInput } from '../../../validators/appointment.validators.js';
import { accounts } from '../identity/tables.js';

export type Applicant = Omit<CreateAppointmentInput, 'appointmentDate' | 'slotNumber' | 'paymentReference' | 'paymentConfirmedByUser' | 'consentAcknowledged'>;
const stamp = (name: string) => timestamp(name, { withTimezone: true });
const amount = (name: string) => bigint(name, { mode: 'bigint' });

export function defineCampaignTables(namespace = 'priyopet_campaign', people = accounts) {
  const schema = pgSchema(namespace);
  const campaigns = schema.table('campaigns', {
    id: uuid('id').defaultRandom().primaryKey(), publicId: text('public_id').notNull().unique(), legacyId: text('legacy_id').unique(),
    slug: text('slug').notNull().unique(), title: text('title').notNull(), sponsor: text('sponsor').notNull(), organizer: text('organizer').notNull(),
    venue: text('venue').notNull(), venueMapQuery: text('venue_map_query').notNull(), startMinute: integer('start_minute').notNull(),
    duration: integer('slot_duration_minutes').notNull(), capacity: integer('max_slots_per_day').notNull(),
    opensAt: stamp('registration_opens_at').notNull(), closesAt: stamp('registration_closes_at').notNull(), fee: amount('fee_minor').notNull(),
    active: boolean('active').notNull().default(true), durationLocked: boolean('duration_locked').notNull().default(false),
    revision: integer('revision').notNull().default(0), createdAt: stamp('created_at'), updatedAt: stamp('updated_at'),
  }, (t) => [check('campaign_config_ck', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{0,159}$' AND ${t.publicId} ~ '^[a-f0-9]{24}$'
    AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId}) AND ${t.opensAt} < ${t.closesAt}
    AND ${t.startMinute} BETWEEN 0 AND 1439 AND ${t.duration} BETWEEN 1 AND 1440 AND ${t.capacity} BETWEEN 1 AND 1440
    AND ${t.startMinute} + ${t.duration} * ${t.capacity} <= 1440 AND ${t.revision} >= 0 AND ${t.fee} BETWEEN 0 AND 7036874417766399`)]);

  const days = schema.table('campaign_days', {
    id: uuid('id').defaultRandom().primaryKey(), campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
    day: date('local_date').notNull(), configured: boolean('configured').notNull().default(true),
    closed: boolean('closed').notNull().default(false), capacity: integer('capacity_override'),
  }, (t) => [unique('campaign_day_date_uq').on(t.campaignId, t.day), unique('campaign_day_scope_uq').on(t.campaignId, t.id),
    check('campaign_day_capacity_ck', sql`${t.capacity} BETWEEN 1 AND 1440`)]);

  const bookings = schema.table('appointments', {
    id: uuid('id').defaultRandom().primaryKey(), publicId: text('public_id').notNull().unique(), legacyId: text('legacy_id').unique(),
    campaignId: uuid('campaign_id').notNull(), dayId: uuid('day_id').notNull(), slot: integer('slot_number').notNull(), time: text('local_time').notNull(),
    guardian: text('guardian_name').notNull(), phone: text('guardian_phone').notNull(), pet: text('pet_name').notNull(),
    applicant: jsonb('applicant_snapshot').$type<Omit<Applicant, 'guardianName' | 'mobileNumber' | 'petName'>>().notNull(),
    consent: boolean('consent_acknowledged'), consentVersion: integer('consent_version'), notes: text('notes').notNull().default(''),
    source: text('source', { enum: APPOINTMENT_SOURCE }).notNull(), bookedBy: uuid('booked_by').references(() => people.id),
    status: text('status', { enum: BOOKING_STATUS }).notNull().default('Pending'),
    active: boolean('active').notNull().default(true), archived: boolean('archived').notNull().default(false),
    ticketRef: text('ticket_reference').notNull(), number: text('appointment_number'),
    revision: integer('revision').notNull().default(0), createdAt: stamp('created_at'), updatedAt: stamp('updated_at'),
  }, (t) => [foreignKey({ name: 'campaign_appointment_day_fk', columns: [t.campaignId, t.dayId], foreignColumns: [days.campaignId, days.id] }),
    unique('campaign_appointment_slot_identity_uq').on(t.id, t.campaignId, t.dayId, t.slot),
    unique('campaign_appointment_scope_uq').on(t.campaignId, t.id),
    unique('campaign_ticket_ref_uq').on(t.campaignId, t.ticketRef),
    uniqueIndex('campaign_active_pet_ux').on(t.campaignId, t.phone, sql`lower(${t.pet})`).where(sql`${t.active}`),
    index('campaign_appointment_dashboard_ix').on(t.campaignId, t.status, t.dayId),
    index('campaign_appointment_history_ix').on(t.campaignId, t.createdAt.desc().nullsLast(), t.publicId.desc()),
    index('campaign_appointment_day_ix').on(t.campaignId, t.dayId),
    index('campaign_guardian_search_ix').using('gin', t.guardian.op('gin_trgm_ops')),
    index('campaign_pet_search_ix').using('gin', t.pet.op('gin_trgm_ops')),
    index('campaign_phone_search_ix').using('gin', t.phone.op('gin_trgm_ops')),
    check('campaign_appointment_shape_ck', sql`${t.publicId} ~ '^[a-f0-9]{24}$' AND (${t.legacyId} IS NULL OR ${t.legacyId} = ${t.publicId})
      AND ${t.time} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ${t.slot} >= 1 AND ${t.revision} >= 0 AND length(${t.ticketRef}) > 0
      AND ${t.source} IN ('public','admin-walkin') AND ${t.status} IN ('Pending','Confirmed','Completed','Cancelled')
      AND ${t.active} = (NOT ${t.archived} AND ${t.status} <> 'Cancelled')`)]);

  const slots = schema.table('campaign_slot_claims', {
    campaignId: uuid('campaign_id').notNull(), dayId: uuid('day_id').notNull(), slot: integer('slot_number').notNull(),
    appointmentId: uuid('appointment_id').unique(), blockReason: text('block_reason'),
    blockActor: uuid('block_actor').references(() => people.id), legacyBlockId: text('legacy_block_id').unique(),
    createdAt: stamp('created_at'),
  }, (t) => [primaryKey({ columns: [t.dayId, t.slot] }),
    foreignKey({ name: 'campaign_slot_day_fk', columns: [t.campaignId, t.dayId], foreignColumns: [days.campaignId, days.id] }),
    foreignKey({ name: 'campaign_slot_appointment_fk', columns: [t.appointmentId, t.campaignId, t.dayId, t.slot],
      foreignColumns: [bookings.id, bookings.campaignId, bookings.dayId, bookings.slot] }),
    check('campaign_slot_kind_ck', sql`${t.slot} >= 1 AND (${t.appointmentId} IS NULL) = (${t.blockReason} IS NOT NULL)
      AND (${t.appointmentId} IS NULL OR (${t.blockActor} IS NULL AND ${t.legacyBlockId} IS NULL))`)]);

  const claims = schema.table('campaign_payment_claims', {
    appointmentId: uuid('appointment_id').primaryKey(), campaignId: uuid('campaign_id').notNull(),
    reference: text('reference'), normalized: text('normalized_reference'), amount: amount('amount_minor'),
    status: text('status', { enum: PAYMENT_STATUS }), active: boolean('active_claim').notNull(), attested: boolean('customer_attested'),
    createdAt: stamp('created_at'),
  }, (t) => [foreignKey({ name: 'campaign_claim_scope_fk', columns: [t.campaignId, t.appointmentId], foreignColumns: [bookings.campaignId, bookings.id] }),
    uniqueIndex('campaign_active_reference_ux').on(t.campaignId, t.normalized).where(sql`${t.active} AND ${t.normalized} IS NOT NULL`),
    index('campaign_reference_lookup_ix').on(t.normalized, t.status), index('campaign_claim_status_ix').on(t.campaignId, t.status),
    index('campaign_reference_search_ix').using('gin', t.reference.op('gin_trgm_ops')),
    check('campaign_claim_shape_ck', sql`(${t.reference} IS NULL) = (${t.normalized} IS NULL) AND ${t.amount} BETWEEN 0 AND 7036874417766399
      AND ${t.status} IN ('Pending Verification','Verified','Rejected')`)]);

  const decisions = schema.table('campaign_payment_decisions', {
    appointmentId: uuid('appointment_id').primaryKey().references(() => claims.appointmentId), outcome: text('outcome', { enum: ['Verified', 'Rejected'] }).notNull(),
    staffId: uuid('staff_id'), realm: text('staff_realm', { enum: ['staff', 'customer'] }).notNull().default('staff'),
    staffPublicId: text('staff_public_id'), at: stamp('decided_at'), reason: text('reason'), imported: boolean('imported').notNull().default(false),
  }, (t) => [foreignKey({ name: 'campaign_decision_staff_fk', columns: [t.staffId, t.realm], foreignColumns: [people.id, people.realm] }),
    check('campaign_decision_ck', sql`${t.realm} = 'staff' AND ${t.outcome} IN ('Verified','Rejected') AND (${t.imported} OR (${t.staffId} IS NOT NULL AND ${t.at} IS NOT NULL))`)]);

  const operations = schema.table('appointment_requests', {
    campaignId: uuid('campaign_id').notNull(), scope: text('operation_scope').notNull(), keyHash: text('key_hash').notNull(),
    fingerprint: text('fingerprint').notNull(), appointmentId: uuid('appointment_id').notNull().unique(),
    receipt: jsonb('receipt').$type<{ id: string; appointmentDate: string; appointmentTime: string; slotNumber: number; bookingStatus: 'Pending' }>().notNull(),
  }, (t) => [primaryKey({ columns: [t.campaignId, t.scope, t.keyHash] }),
    foreignKey({ name: 'campaign_request_booking_fk', columns: [t.campaignId, t.appointmentId], foreignColumns: [bookings.campaignId, bookings.id] })]);

  const history = schema.table('appointment_history', {
    appointmentId: uuid('appointment_id').notNull().references(() => bookings.id), seq: integer('sequence').notNull(),
    action: text('action').notNull(), status: text('status').notNull(), actor: uuid('actor').references(() => people.id), at: stamp('occurred_at'),
  }, (t) => [primaryKey({ columns: [t.appointmentId, t.seq] })]);
  const intents = schema.table('campaign_notification_intents', {
    id: uuid('id').defaultRandom().primaryKey(), appointmentId: uuid('appointment_id').notNull().references(() => bookings.id),
    event: text('event').notNull(), revision: integer('revision').notNull(), state: text('state').notNull().default('Pending'), at: stamp('created_at').notNull().defaultNow(),
  }, (t) => [unique('campaign_intent_event_uq').on(t.appointmentId, t.event, t.revision), index('campaign_intent_pending_ix').on(t.at).where(sql`${t.state} = 'Pending'`)]);
  const exceptions = schema.table('campaign_reconciliation', {
    source: text('source_id').primaryKey(), campaignId: uuid('campaign_id').references(() => campaigns.id),
    reason: text('reason').notNull(), evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull(), createdAt: stamp('recorded_at').notNull().defaultNow(),
  });
  return { campaigns, days, bookings, slots, claims, decisions, operations, history, intents, exceptions };
}

export type CampaignTables = ReturnType<typeof defineCampaignTables>;

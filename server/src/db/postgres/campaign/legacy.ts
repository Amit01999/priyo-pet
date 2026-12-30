import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { APPOINTMENT_SOURCE, BOOKING_STATUS, PAYMENT_AMOUNT_BDT, PAYMENT_STATUS } from '../../../config/constants.js';
import { calendarDate } from '../../../validators/primitives.js';
import { poisha, publicId, type CommerceRepository } from '../commerce/repository.js';
import { normalizeShopReference } from '../sales/checkout.js';
import { campaignScope, confirmSchedule, type CampaignScope } from './schedule.js';

const id = z.string().transform(publicId);
const stamp = z.date().nullish();
const dates = z.object({ createdAt: stamp, updatedAt: stamp });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const money = z.union([z.string(), z.number()]).transform(poisha);
const sourceCampaign = dates.extend({ _id: id, slug: z.string().regex(/^[a-z\d][a-z\d-]{0,159}$/), title: z.string().min(1), sponsor: z.string(),
  organizer: z.string(), venue: z.string(), venueMapQuery: z.string(), dates: z.array(calendarDate).min(1).max(366), dailyStartTime: time,
  slotDurationMinutes: z.number().int().min(1).max(1440), maxSlotsPerDay: z.number().int().min(1).max(1440),
  registrationOpensAt: z.date(), registrationClosesAt: z.date(), dayStatus: z.record(z.string(),z.enum(['open', 'closed'])).default({}),
  dayCapacity: z.record(z.string(),z.number().int().min(1).max(1440)).default({}), fee: money.optional(), isActive: z.boolean().optional(), slotDurationLocked: z.boolean().optional(),
});
const sourceBlock = dates.extend({ _id: id, campaignId: id, date: calendarDate, slotNumber: z.number().int().positive(),
  reason: z.string().default(''), blockedByAdminId: id.optional() });
const sourceAppointment = dates.extend({ _id: id, campaignId: id, guardianName: z.string(), mobileNumber: z.string(),
  alternateMobileNumber: z.string().optional(), email: z.string(), petName: z.string(), animalType: z.array(z.string()), breed: z.string().optional(),
  gender: z.string(), age: z.string(), weight: z.string(), colorMarkings: z.string(), previousVaccinationInfo: z.string(), currentHealthStatus: z.string(), hearAboutCampaign: z.string(),
  appointmentDate: calendarDate, appointmentTime: time, slotNumber: z.number().int().positive(), source: z.enum(APPOINTMENT_SOURCE).default('public'),
  bookingStatus: z.enum(BOOKING_STATUS), isActive: z.boolean().optional(), paymentReference: z.string().trim().min(1).nullish(),
  paymentAmount: money.nullish(), paymentStatus: z.enum(PAYMENT_STATUS).nullish(), verifiedAt: stamp, verifiedBy: id.nullish(),
  paymentConfirmedByUser: z.boolean().nullish(), paymentRejectionReason: z.string().nullish(), notes: z.string().optional(),
  consentAcknowledged: z.boolean().nullish(), consentTextVersion: z.number().int().positive().nullish(), appointmentNumber: z.string().nullish(),
  ticketReference: z.string().min(1).nullish(), statusHistory: z.array(z.object({ status: z.enum(BOOKING_STATUS), at: stamp, action: z.string().optional() })).default([]),
});

const key = (row: unknown) => {
  const raw = (row as { _id?: unknown } | null)?._id;
  return typeof raw === 'string' && /^[a-f\d]{24}$/i.test(raw) ? raw.toLowerCase() : 'unknown';
};
const serialize = (data: object) => JSON.parse(JSON.stringify(data, (_key, value) => typeof value === 'bigint' ? value.toString() : value));
function reason(error: unknown) {
  if (error instanceof z.ZodError) return 'invalid_source_record';
  if (error instanceof Review) return error.message;
  const code = (error as { code?: string; cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
  if (code === '23505' || code === '23514' || code === '23503') return 'conflicting_database_evidence';
  throw error;
}
class Review extends Error {}

/** This isolated converter only reads and writes synthetic fixture data supplied by the caller. */
export async function importCampaignFixture(repository: CommerceRepository, source: { campaigns: readonly unknown[]; blocks?: readonly unknown[];
  appointments?: readonly unknown[]; guards?: readonly { id: string; campaignId?: string; state: string }[] }) {
  const report: { id: string; state: 'imported' | 'existing' | 'review'; reason?: string }[] = [];
  const duplicates = new Map<string, number>();
  const index = (values: string[]) => { for (const value of values) duplicates.set(value, (duplicates.get(value) ?? 0) + 1); };
  const slotKey = (campaign: string, day: string, slot: number) => `slot:${campaign}:${day}:${slot}`;
  const bookingKeys = (row: z.infer<typeof sourceAppointment>) => [`booking:${row._id}`, ...(row.isActive ?? row.bookingStatus !== 'Cancelled' ? [
    slotKey(row.campaignId, row.appointmentDate, row.slotNumber), `pet:${row.campaignId}:${row.mobileNumber}:${row.petName.toLowerCase()}`,
    ...(row.paymentReference ? [`payment:${row.campaignId}:${normalizeShopReference(row.paymentReference)}`] : []),
  ] : [])];
  for (const raw of source.campaigns) index([`campaign:${key(raw)}`]);
  for (const raw of source.blocks ?? []) {
    const parsed = sourceBlock.safeParse(raw);
    if (parsed.success) index([`block:${parsed.data._id}`, slotKey(parsed.data.campaignId, parsed.data.date, parsed.data.slotNumber)]);
  }
  for (const raw of source.appointments ?? []) {
    const parsed = sourceAppointment.safeParse(raw);
    if (parsed.success) index(bookingKeys(parsed.data));
  }
  const conflict = (keys: string[]) => keys.some((value) => (duplicates.get(value) ?? 0) > 1);
  async function collect(kind: string, rows: readonly unknown[], work: (tx: CampaignScope, raw: unknown) => Promise<'imported' | 'existing'>) {
    for (const raw of rows) {
      const sourceId = key(raw);
      try {
        const state = await repository.transact(async (base) => {
          const tx = campaignScope(base);
          await tx.db.execute(sql`select pg_advisory_xact_lock(hashtext(${tx.t.schema.schemaName}), 30907)`);
          return work(tx, raw);
        });
        report.push({ id: sourceId, state });
      } catch (error) {
        const note = reason(error);
        await repository.transact(async (base) => {
          const tx = campaignScope(base);
          const candidate = (raw as { campaignId?: string } | null)?.campaignId;
          const [campaign] = typeof candidate === 'string' ? await tx.db.select().from(tx.c.campaigns).where(eq(tx.c.campaigns.publicId, candidate)) : [];
          await tx.db.insert(tx.c.exceptions).values({ source: `${kind}:${sourceId}`, campaignId: campaign?.id,
            reason: note, evidence: serialize({ original: raw }) }).onConflictDoNothing();
        });
        report.push({ id: sourceId, state: 'review', reason: note });
      }
    }
  }

  await collect('campaign', source.campaigns, async ({ db, c }, raw) => {
    const row = sourceCampaign.parse(raw);
    if (conflict([`campaign:${row._id}`]) || new Set(row.dates).size !== row.dates.length) throw new Review('duplicate_source_campaign_or_date');
    const [existing] = await db.select().from(c.campaigns).where(eq(c.campaigns.publicId, row._id));
    if (existing) {
      if (existing.legacyId !== row._id) throw new Review('conflicting_campaign_id');
      return 'existing';
    }
    const startMinute = Number(row.dailyStartTime.slice(0,2)) * 60 + Number(row.dailyStartTime.slice(3));
    const config = { startMinute, duration: row.slotDurationMinutes, capacity: row.maxSlotsPerDay, opensAt: row.registrationOpensAt, closesAt: row.registrationClosesAt };
    try { confirmSchedule(config); } catch { throw new Review('invalid_source_schedule'); }
    const [campaign] = await db.insert(c.campaigns).values({ ...config, publicId: row._id, legacyId: row._id, slug: row.slug, title: row.title,
      sponsor: row.sponsor, organizer: row.organizer, venue: row.venue, venueMapQuery: row.venueMapQuery,
      fee: row.fee ?? BigInt(PAYMENT_AMOUNT_BDT * 100), createdAt: row.createdAt, updatedAt: row.updatedAt,
      active: row.isActive ?? true, durationLocked: row.slotDurationLocked ?? false }).returning();
    await db.insert(c.days).values(row.dates.map((day) => ({ campaignId: campaign.id, day, closed: row.dayStatus[day] === 'closed', capacity: row.dayCapacity[day] ?? null })));
    return 'imported';
  });

  async function findSourceDay({ db, c }: CampaignScope, publicCampaign: string, date: string) {
    const [campaign] = await db.select().from(c.campaigns).where(eq(c.campaigns.publicId, publicCampaign)).for('update');
    if (!campaign) throw new Review('missing_campaign');
    const [day] = await db.select().from(c.days).where(and(eq(c.days.campaignId, campaign.id), eq(c.days.day, date)));
    if (!day) throw new Review('date_not_configured');
    return { campaign, day };
  }

  await collect('block', source.blocks ?? [], async (tx, raw) => {
    const row = sourceBlock.parse(raw);
    if (conflict([`block:${row._id}`, slotKey(row.campaignId, row.date, row.slotNumber)])) throw new Review('overlapping_slot');
    const { db, c, a } = tx;
    const { campaign, day } = await findSourceDay(tx, row.campaignId, row.date);
    if (row.slotNumber > (day.capacity ?? campaign.capacity)) throw new Review('slot_out_of_range');
    if (await db.$count(c.slots, eq(c.slots.legacyBlockId, row._id))) return 'existing';
    const [author] = row.blockedByAdminId ? await db.select({ id: a.id }).from(a).where(and(eq(a.publicId, row.blockedByAdminId), eq(a.realm, 'staff'))) : [];
    await db.insert(c.slots).values({ campaignId: campaign.id, dayId: day.id, slot: row.slotNumber, blockReason: row.reason,
      blockActor: author?.id, legacyBlockId: row._id, createdAt: row.createdAt });
    return 'imported';
  });

  await collect('appointment', source.appointments ?? [], async (tx, raw) => {
    const row = sourceAppointment.parse(raw);
    if (conflict(bookingKeys(row))) throw new Review('conflicting_source_booking');
    const { db, c, a } = tx;
    const { campaign, day } = await findSourceDay(tx, row.campaignId, row.appointmentDate);
    const [previous] = await db.select().from(c.bookings).where(eq(c.bookings.publicId, row._id));
    if (previous) {
      if (previous.legacyId !== row._id || previous.campaignId !== campaign.id || previous.dayId !== day.id || previous.slot !== row.slotNumber)
        throw new Review('conflicting_appointment_replay');
      const [payment] = await db.select().from(c.claims).where(eq(c.claims.appointmentId, previous.id));
      if (payment.reference !== (row.paymentReference ?? null) || payment.amount !== (row.paymentAmount ?? null)) throw new Review('conflicting_payment_replay');
      return 'existing';
    }
    const active = row.bookingStatus !== 'Cancelled';
    if (row.isActive !== undefined && row.isActive !== active) throw new Review('active_status_conflict');
    if (active && row.slotNumber > (day.capacity ?? campaign.capacity)) throw new Review('slot_out_of_range');
    const { alternateMobileNumber, email, animalType, breed, gender, age, weight, colorMarkings, previousVaccinationInfo, currentHealthStatus, hearAboutCampaign } = row;
    const applicant = { alternateMobileNumber, email, animalType, breed, gender, age, weight, colorMarkings, previousVaccinationInfo, currentHealthStatus, hearAboutCampaign } as CampaignScope['c']['bookings']['$inferInsert']['applicant'];
    const [booking] = await db.insert(c.bookings).values({ publicId: row._id, legacyId: row._id, campaignId: campaign.id, dayId: day.id,
      slot: row.slotNumber, time: row.appointmentTime, guardian: row.guardianName, phone: row.mobileNumber, pet: row.petName, applicant,
      consent: row.consentAcknowledged, consentVersion: row.consentTextVersion, notes: row.notes, source: row.source,
      status: row.bookingStatus, active, ticketRef: row.ticketReference ?? row._id, number: row.appointmentNumber,
      revision: Math.max(row.statusHistory.length - 1, 0), createdAt: row.createdAt, updatedAt: row.updatedAt }).returning();
    if (active) await db.insert(c.slots).values({ campaignId: campaign.id, dayId: day.id, slot: row.slotNumber, appointmentId: booking.id, createdAt: row.createdAt });
    await db.insert(c.claims).values({ appointmentId: booking.id, campaignId: campaign.id, reference: row.paymentReference,
      normalized: row.paymentReference ? normalizeShopReference(row.paymentReference) : null, amount: row.paymentAmount,
      status: row.paymentStatus, active, attested: row.paymentConfirmedByUser, createdAt: row.createdAt });
    if (row.paymentStatus === 'Verified' || row.paymentStatus === 'Rejected') {
      const [author] = row.verifiedBy ? await db.select({ id: a.id }).from(a).where(and(eq(a.publicId, row.verifiedBy), eq(a.realm, 'staff'))) : [];
      await db.insert(c.decisions).values({ appointmentId: booking.id, outcome: row.paymentStatus, staffId: author?.id,
        staffPublicId: row.verifiedBy, at: row.verifiedAt, reason: row.paymentRejectionReason, imported: true });
    }
    if (row.statusHistory.length) await db.insert(c.history).values(row.statusHistory.map((change, seq) => ({ appointmentId: booking.id,
      seq, status: change.status, at: change.at, action: change.action ?? 'Imported' })));
    if (!row.paymentStatus || !row.paymentReference || row.paymentAmount == null ||
      ((row.bookingStatus === 'Confirmed' || row.bookingStatus === 'Completed') && row.paymentStatus !== 'Verified') ||
      (active && row.appointmentTime !== `${String(Math.floor((campaign.startMinute + (row.slotNumber - 1) * campaign.duration) / 60)).padStart(2,'0')}:${String((campaign.startMinute + (row.slotNumber - 1) * campaign.duration) % 60).padStart(2,'0')}`))
      await db.insert(c.exceptions).values({ source: `evidence:${row._id}`, campaignId: campaign.id, reason: 'historical_payment_or_time_requires_review',
        evidence: { booking: row._id, paymentStatus: row.paymentStatus, sourceTime: row.appointmentTime } }).onConflictDoNothing();
    return 'imported';
  });

  for (const guard of source.guards ?? []) await repository.transact(async (base) => {
    const { db, c } = campaignScope(base);
    const [campaign] = guard.campaignId ? await db.select().from(c.campaigns).where(eq(c.campaigns.publicId, guard.campaignId)) : [];
    await db.insert(c.exceptions).values({ source: `guard:${guard.id}`, campaignId: campaign?.id, reason: 'interrupted_legacy_guard',
      evidence: { originalId: guard.id, campaign: guard.campaignId, state: guard.state } }).onConflictDoNothing();
  });
  return report;
}

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES, PAYMENT_AMOUNT_BDT } from '../../../config/constants.js';
import { dhakaDateTimeToUtc } from '../../../config/timezone.js';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { calendarDate, numberInput } from '../../../validators/primitives.js';
import { updateDayStatusSchema } from '../../../validators/campaign.validators.js';
import { blockSlotSchema, unblockSlotSchema } from '../../../validators/slot.validators.js';
import { accountFor, bdt, commerceWrite, poisha, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import { makePublicId } from '../identity/tokens.js';
import { defineCampaignTables, type CampaignTables } from './schema.js';

export type Campaign = CampaignTables['campaigns']['$inferSelect'];
export type Day = CampaignTables['days']['$inferSelect'];
export type CampaignScope = Scope & { c: CampaignTables };
export const campaignScope = (tx: Scope): CampaignScope => ({ ...tx, c: defineCampaignTables(
  tx.t.schema.schemaName === 'priyopet_commerce' ? undefined : `${tx.t.schema.schemaName}_cam`, tx.a) });

const nonempty = z.string().trim().min(1).max(500);
const scheduleCount = numberInput.pipe(z.number().int().min(1).max(1440));
const dateTime = z.union([z.date(), z.string().datetime({ offset: true }).pipe(z.coerce.date())]);
const startTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const config = z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z\d][a-z\d-]{0,159}$/), title: nonempty,
  sponsor: nonempty, organizer: nonempty, venue: nonempty, venueMapQuery: nonempty,
  dates: z.array(calendarDate).min(1).max(366).refine((dates) => new Set(dates).size === dates.length, 'Campaign dates must be unique'),
  dailyStartTime: startTime, slotDurationMinutes: scheduleCount, maxSlotsPerDay: scheduleCount,
  registrationOpensAt: dateTime, registrationClosesAt: dateTime,
  feeBdt: z.union([z.string(), z.number()]).transform(poisha).optional(), isActive: z.boolean().optional(),
});
const capacityInput = z.object({ date: calendarDate, capacity: scheduleCount.nullable() });

const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const hhmm = (minutes: number) => `${Math.floor(minutes / 60).toString().padStart(2, '0')}:${(minutes % 60).toString().padStart(2, '0')}`;
export const registrationOpen = (campaign: Campaign, now: Date) => now >= campaign.opensAt && now <= campaign.closesAt;
export const capacityOf = (campaign: Campaign, day: Day) => day.capacity ?? campaign.capacity;

export async function findCampaign(tx: CampaignScope, slug: string, options: { lock?: boolean; inactive?: boolean } = {}) {
  if (typeof slug !== 'string' || !/^[a-z\d][a-z\d-]{0,159}$/i.test(slug)) throw NotFound('Campaign not found');
  const q = tx.db.select().from(tx.c.campaigns).where(and(eq(tx.c.campaigns.slug, slug.toLowerCase()),
    options.inactive ? undefined : eq(tx.c.campaigns.active, true)));
  const [row] = await (options.lock ? q.for('update') : q);
  if (!row) throw NotFound('Campaign not found');
  return row;
}

export async function findDay(tx: CampaignScope, campaign: Campaign, input: string) {
  const key = calendarDate.parse(input);
  const [day] = await tx.db.select().from(tx.c.days).where(and(eq(tx.c.days.campaignId, campaign.id), eq(tx.c.days.day, key), eq(tx.c.days.configured, true)));
  if (!day) throw BadRequest('That date is not part of this campaign', { appointmentDate: ['Invalid date'] });
  return day;
}

export function slotTime(campaign: Campaign, day: Day, slot: number, now: Date) {
  if (!Number.isInteger(slot) || slot < 1 || slot > capacityOf(campaign, day))
    throw Conflict('That slot number does not exist for this campaign', ERROR_CODES.SLOT_OUT_OF_RANGE);
  const start = campaign.startMinute + (slot - 1) * campaign.duration;
  if (start + campaign.duration > 1440) throw BadRequest('This slot extends beyond the configured campaign date');
  const startTime = hhmm(start);
  return { startTime, isPast: dhakaDateTimeToUtc(day.day, startTime) < now };
}

export function confirmSchedule(campaign: Pick<Campaign, 'opensAt' | 'closesAt' | 'startMinute' | 'duration' | 'capacity'>) {
  if (campaign.opensAt >= campaign.closesAt) throw BadRequest('Registration must close after it opens');
  if (campaign.startMinute + campaign.duration * campaign.capacity > 1440)
    throw BadRequest('This slot extends beyond the configured campaign date');
}

export async function daysOf(tx: CampaignScope, campaign: Campaign) {
  return tx.db.select().from(tx.c.days).where(and(eq(tx.c.days.campaignId, campaign.id), eq(tx.c.days.configured, true))).orderBy(asc(tx.c.days.day));
}

export function campaignView(campaign: Campaign, days: Day[], merchant: string) {
  return { slug: campaign.slug, title: campaign.title, sponsor: campaign.sponsor, organizer: campaign.organizer,
    venue: campaign.venue, venueMapQuery: campaign.venueMapQuery, dates: days.map((day) => day.day), dailyStartTime: hhmm(campaign.startMinute),
    slotDurationMinutes: campaign.duration, maxSlotsPerDay: campaign.capacity,
    dayStatus: Object.fromEntries(days.filter((day) => day.closed).map(({ day }) => [day, 'closed'])),
    registrationOpensAt: campaign.opensAt, registrationClosesAt: campaign.closesAt,
    paymentInfo: { method: 'bKash' as const, bkashNumber: merchant, amountBdt: bdt(campaign.fee) } };
}

export function campaignSchedule(repository: CommerceRepository, options: { clock?: () => Date; merchant?: string;
  payment?: (tx:Scope) => Promise<{merchant:string;qrUrl:string|null}> } = {}) {
  const clock = options.clock ?? (() => new Date());
  function staffWrite<T>(staff: CommerceSession, slug: string, work: (tx: CampaignScope, row: Campaign) => Promise<T>, inactive = false) {
    return commerceWrite(repository, async (base) => {
      const tx = campaignScope(base);
      await accountFor(tx, staff, 'staff', true);
      return work(tx, await findCampaign(tx, slug, { lock: true, inactive }));
    });
  }
  async function markRevision(tx: CampaignScope, current: Campaign) {
    await tx.db.update(tx.c.campaigns).set({ revision: current.revision + 1, updatedAt: clock() }).where(eq(tx.c.campaigns.id, current.id));
  }
  return {
    detail: (slug: string, staff?: CommerceSession) => repository.read(async (base) => {
      const tx = campaignScope(base);
      if (staff) await accountFor(tx, staff, 'staff');
      const campaign = await findCampaign(tx, slug, { inactive: !!staff });
      const days = await daysOf(tx, campaign);
      const method=await options.payment?.(base);
      const detail=campaignView(campaign,days,method?.merchant??options.merchant??'');
      const view={...detail,paymentInfo:{...detail.paymentInfo,...(method?.qrUrl?{qrUrl:method.qrUrl}:{})}};
      return staff ? { ...view, _id: campaign.publicId, isActive: campaign.active, revision: campaign.revision,
        slotDurationLocked: campaign.durationLocked, dayCapacity: Object.fromEntries(days.map((d) => [d.day, capacityOf(campaign, d)])) } : view;
    }),
    create: (staff: CommerceSession, value: unknown) => commerceWrite(repository, async (base) => {
      const tx = campaignScope(base);
      await accountFor(tx, staff, 'staff', true);
      const input = config.parse(value);
      const row = { slug: input.slug, title: input.title, sponsor: input.sponsor, organizer: input.organizer, venue: input.venue,
        venueMapQuery: input.venueMapQuery, startMinute: minute(input.dailyStartTime), duration: input.slotDurationMinutes,
        capacity: input.maxSlotsPerDay, opensAt: input.registrationOpensAt, closesAt: input.registrationClosesAt,
        fee: input.feeBdt ?? BigInt(PAYMENT_AMOUNT_BDT * 100), active: input.isActive ?? true };
      confirmSchedule(row);
      const at = clock();
      const [campaign] = await tx.db.insert(tx.c.campaigns).values({ ...row, publicId: makePublicId(), createdAt: at, updatedAt: at }).returning();
      await tx.db.insert(tx.c.days).values(input.dates.map((day) => ({ day, campaignId: campaign.id })));
      return campaign;
    }),
    configure: (staff: CommerceSession, slug: string, value: unknown, expected?: number) => staffWrite(staff, slug, async (tx, campaign) => {
      const input = config.omit({ slug: true }).partial().parse(value);
      if (Object.keys(input).length === 0) throw BadRequest('Provide at least one field to update');
      if (expected !== undefined && expected !== campaign.revision) throw Conflict('Campaign settings changed. Refresh before saving', ERROR_CODES.WORKFLOW_CONFLICT);
      const next = { title: input.title ?? campaign.title, sponsor: input.sponsor ?? campaign.sponsor, organizer: input.organizer ?? campaign.organizer,
        venue: input.venue ?? campaign.venue, venueMapQuery: input.venueMapQuery ?? campaign.venueMapQuery,
        startMinute: input.dailyStartTime ? minute(input.dailyStartTime) : campaign.startMinute,
        duration: input.slotDurationMinutes ?? campaign.duration, capacity: input.maxSlotsPerDay ?? campaign.capacity,
        opensAt: input.registrationOpensAt ?? campaign.opensAt, closesAt: input.registrationClosesAt ?? campaign.closesAt,
        fee: input.feeBdt ?? campaign.fee, active: input.isActive ?? campaign.active };
      confirmSchedule(next);
      if (next.duration !== campaign.duration && (campaign.durationLocked || await tx.db.$count(tx.c.bookings, eq(tx.c.bookings.campaignId, campaign.id))))
        throw Conflict('Slot duration is locked because appointments already exist for this campaign.', ERROR_CODES.DURATION_LOCKED);
      const activeDays = await daysOf(tx, campaign);
      const proposed = input.dates ?? activeDays.map(({ day }) => day);
      const assigned = await tx.db.select({ dayId: tx.c.slots.dayId, slot: tx.c.slots.slot }).from(tx.c.slots).where(eq(tx.c.slots.campaignId, campaign.id));
      for (const day of activeDays) {
        const capacity = day.capacity ?? next.capacity;
        if (capacity > next.capacity || next.startMinute + next.duration * capacity > 1440)
          throw Conflict('Adjust day capacity before changing the campaign limits', ERROR_CODES.CAPACITY_CONFLICT);
        if (assigned.some((slot) => slot.dayId === day.id && (!proposed.includes(day.day) || slot.slot > capacity ||
          next.startMinute !== campaign.startMinute || next.duration !== campaign.duration)))
          throw Conflict('The change would invalidate a booked or blocked slot', ERROR_CODES.CAPACITY_CONFLICT);
      }
      if (input.dates) {
        const removed = activeDays.filter((d) => !proposed.includes(d.day)).map((d) => d.id);
        if (removed.length) await tx.db.update(tx.c.days).set({ configured: false }).where(inArray(tx.c.days.id, removed));
        for (const day of proposed.filter((key) => !activeDays.some((d) => d.day === key)))
          await tx.db.insert(tx.c.days).values({ campaignId: campaign.id, day }).onConflictDoUpdate({
            target: [tx.c.days.campaignId, tx.c.days.day], set: { configured: true, capacity: null },
          });
      }
      const [updated] = await tx.db.update(tx.c.campaigns).set({ ...next, revision: campaign.revision + 1, updatedAt: clock() })
        .where(eq(tx.c.campaigns.id, campaign.id)).returning();
      return updated;
    }, true),
    dayStatus: (staff: CommerceSession, slug: string, raw: unknown) => staffWrite(staff, slug, async (tx, campaign) => {
      const input = updateDayStatusSchema.parse(raw);
      const day = await findDay(tx, campaign, input.date);
      await tx.db.update(tx.c.days).set({ closed: input.status === 'closed' }).where(eq(tx.c.days.id, day.id));
      await markRevision(tx, campaign);
    }),
    dayCapacity: (staff: CommerceSession, slug: string, raw: unknown, expected?: number) => staffWrite(staff, slug, async (tx, campaign) => {
      const input = capacityInput.parse(raw);
      if (expected !== undefined && expected !== campaign.revision) throw Conflict('Campaign settings changed', ERROR_CODES.WORKFLOW_CONFLICT);
      const day = await findDay(tx, campaign, input.date);
      const capacity = input.capacity ?? campaign.capacity;
      if (capacity > campaign.capacity || await tx.db.$count(tx.c.slots, and(eq(tx.c.slots.dayId, day.id), sql`${tx.c.slots.slot} > ${capacity}`)))
        throw Conflict('Capacity would invalidate an existing booking or block', ERROR_CODES.CAPACITY_CONFLICT);
      await tx.db.update(tx.c.days).set({ capacity: input.capacity }).where(eq(tx.c.days.id, day.id));
      await markRevision(tx, campaign);
    }),
    block: (staff: CommerceSession, slug: string, raw: unknown) => staffWrite(staff, slug, async (tx, campaign) => {
      const input = blockSlotSchema.parse(raw);
      const day = await findDay(tx, campaign, input.date);
      slotTime(campaign, day, input.slotNumber, clock());
      const [saved] = await tx.db.insert(tx.c.slots).values({ campaignId: campaign.id, dayId: day.id, slot: input.slotNumber,
        blockReason: input.reason, blockActor: staff.accountId, createdAt: clock() }).onConflictDoUpdate({
        target: [tx.c.slots.dayId, tx.c.slots.slot], set: { blockReason: input.reason, blockActor: staff.accountId },
        setWhere: sql`${tx.c.slots.appointmentId} IS NULL`,
      }).returning();
      if (!saved) throw Conflict('This slot already has an active appointment. Cancel it first.', ERROR_CODES.SLOT_TAKEN);
    }),
    unblock: (staff: CommerceSession, slug: string, raw: unknown) => staffWrite(staff, slug, async (tx, campaign) => {
      const input = unblockSlotSchema.parse(raw);
      const day = await findDay(tx, campaign, input.date);
      slotTime(campaign, day, input.slotNumber, clock());
      await tx.db.delete(tx.c.slots).where(and(eq(tx.c.slots.dayId, day.id), eq(tx.c.slots.slot, input.slotNumber), sql`${tx.c.slots.appointmentId} IS NULL`));
    }),
    availability: (slug: string, date: string, staff?: CommerceSession) => repository.read(async (base) => {
      const tx = campaignScope(base);
      if (staff) await accountFor(tx, staff, 'staff');
      const campaign = await findCampaign(tx, slug);
      const day = await findDay(tx, campaign, date);
      const claims = await tx.db.select().from(tx.c.slots).where(eq(tx.c.slots.dayId, day.id));
      const occupied = new Map(claims.map((claim) => [claim.slot, claim]));
      const now = clock();
      const closed = !staff && (day.closed || !registrationOpen(campaign, now));
      const slots = Array.from({ length: capacityOf(campaign, day) }, (_, index) => {
        const slotNumber = index + 1;
        const { startTime, isPast } = slotTime(campaign, day, slotNumber, now);
        const claim = occupied.get(slotNumber);
        const status = claim ? claim.appointmentId ? 'booked' : 'blocked' : isPast ? 'past' : closed ? 'blocked' : 'available';
        return { slotNumber, startTime, status, ...(staff && claim?.blockReason !== null ? { blockReason: claim?.blockReason } : {}) };
      });
      return { date: day.day, total: slots.length, remaining: slots.filter(({ status }) => status === 'available').length, slots };
    }),
  };
}

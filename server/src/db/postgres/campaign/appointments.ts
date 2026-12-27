import { and, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { appointmentStatusActions, canResolveAppointmentPayment } from '../../../domain/paymentWorkflow.js';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { hashToken } from '../../../utils/tokens.js';
import { adminCreateAppointmentSchema, createAppointmentSchema, rejectPaymentSchema, updateNotesSchema, updateStatusSchema } from '../../../validators/appointment.validators.js';
import { accountFor, bdt, commerceWrite, type CommerceRepository, type CommerceSession } from '../commerce/repository.js';
import { normalizePostgresError } from '../errors.js';
import { makePublicId } from '../identity/tokens.js';
import { normalizeShopReference } from '../sales/checkout.js';
import { campaignScope, findCampaign, findDay, registrationOpen, slotTime, type Campaign, type CampaignScope, type Day } from './schedule.js';

const requestKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Use a 32-byte random request token');
type Booking = CampaignScope['c']['bookings']['$inferSelect'];
type Claim = CampaignScope['c']['claims']['$inferSelect'];
type Decision = CampaignScope['c']['decisions']['$inferSelect'];

export function appointmentRows({ db, c }: CampaignScope) {
  return db.select({ booking: c.bookings, day: c.days.day, claim: c.claims, decision: c.decisions }).from(c.bookings)
    .innerJoin(c.days, eq(c.days.id, c.bookings.dayId))
    .leftJoin(c.claims, eq(c.claims.appointmentId, c.bookings.id)).leftJoin(c.decisions, eq(c.decisions.appointmentId, c.bookings.id));
}

export function appointmentView({ booking, day, claim, decision }: { booking: Booking; day: string; claim: Claim | null; decision: Decision | null }, campaign: Campaign) {
  return { _id: booking.publicId, campaignId: campaign.publicId, guardianName: booking.guardian, mobileNumber: booking.phone,
    petName: booking.pet, ...booking.applicant, consentAcknowledged: booking.consent, consentTextVersion: booking.consentVersion,
    appointmentDate: day, appointmentTime: booking.time, slotNumber: booking.slot, bookingStatus: booking.status, notes: booking.notes,
    source: booking.source, isActive: booking.active, paymentMethod: claim?.reference ? 'bKash' : undefined,
    paymentAmount: claim?.amount != null ? bdt(claim.amount) : undefined, paymentReference: claim?.reference ?? undefined,
    paymentStatus: claim?.status ?? undefined, paymentConfirmedByUser: claim?.attested ?? undefined, verifiedBy: decision?.staffPublicId ?? undefined,
    verifiedAt: decision?.at ?? undefined, paymentRejectionReason: decision?.reason ?? undefined,
    createdAt: booking.createdAt, updatedAt: booking.updatedAt, ticketReference: booking.ticketRef, appointmentNumber: booking.number ?? undefined };
}

export async function getBooking(tx: CampaignScope, campaign: Campaign, id: string) {
  if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) throw NotFound('Appointment not found');
  const [row] = await appointmentRows(tx).where(and(eq(tx.c.bookings.campaignId, campaign.id),
    eq(tx.c.bookings.publicId, id.toLowerCase()), eq(tx.c.bookings.archived, false)));
  if (!row) throw NotFound('Appointment not found');
  return row;
}

async function holdSlot(tx: CampaignScope, campaign: Campaign, day: Day, booking: Booking, at: Date) {
  const [created] = await tx.db.insert(tx.c.slots).values({ campaignId: campaign.id, dayId: day.id, slot: booking.slot,
    appointmentId: booking.id, createdAt: at }).onConflictDoNothing().returning();
  if (!created) {
    const [occupied] = await tx.db.select().from(tx.c.slots).where(and(eq(tx.c.slots.dayId, day.id), eq(tx.c.slots.slot, booking.slot)));
    throw occupied?.blockReason != null
      ? Conflict('That slot is currently blocked by the organizers', ERROR_CODES.SLOT_BLOCKED)
      : Conflict('That slot was just booked by someone else', ERROR_CODES.SLOT_TAKEN);
  }
}

function isUncertain(error: unknown) {
  const cause = (error as { cause?: unknown } | null)?.cause ?? error;
  return normalizePostgresError(cause) === 'connection' || (cause instanceof Error && /connection terminated|connection closed|query read timeout/i.test(cause.message));
}

export function campaignAppointments(repository: CommerceRepository, clock = () => new Date()) {
  async function submit(slug: string, raw: unknown, token?: string, staff?: CommerceSession) {
    if (staff) adminCreateAppointmentSchema.parse(raw);
    const input = createAppointmentSchema.parse(raw);
    const { appointmentDate, slotNumber, guardianName, mobileNumber, petName, consentAcknowledged, paymentReference, paymentConfirmedByUser, ...applicant } = input;
    const normalized = normalizeShopReference(paymentReference);
    const fingerprint = hashToken(JSON.stringify([appointmentDate, slotNumber, guardianName, mobileNumber, petName, consentAcknowledged,
      normalized, paymentConfirmedByUser, applicant]));
    const keyHash = token ? hashToken(requestKey.parse(token)) : undefined;
    const scope = staff ? `staff:${staff.accountId}` : 'public';
    async function replay(tx: CampaignScope, campaign: Campaign) {
      if (!keyHash) return undefined;
      const [original] = await tx.db.select().from(tx.c.operations).where(and(eq(tx.c.operations.campaignId, campaign.id),
        eq(tx.c.operations.scope, scope), eq(tx.c.operations.keyHash, keyHash)));
      if (!original) return undefined;
      if (original.fingerprint !== fingerprint) throw Conflict('This booking request is already in use', ERROR_CODES.WORKFLOW_CONFLICT);
      return original.receipt;
    }
    try {
      return await commerceWrite(repository, async (base) => {
        const tx = campaignScope(base);
        if (staff) await accountFor(tx, staff, 'staff', true);
        const campaign = await findCampaign(tx, slug, { lock: true, inactive: true });
        const previous = await replay(tx, campaign);
        if (previous) return staff ? appointmentView(await getBooking(tx, campaign, previous.id), campaign) : previous;
        if (!campaign.active) throw NotFound('Campaign not found');
        const at = clock();
        const day = await findDay(tx, campaign, appointmentDate);
        const slot = slotTime(campaign, day, slotNumber, at);
        if (!staff) {
          if (!registrationOpen(campaign, at)) throw Conflict('Registration is not currently open for this campaign', ERROR_CODES.REGISTRATION_CLOSED);
          if (day.closed) throw Conflict('Bookings are closed for this day', ERROR_CODES.DAY_CLOSED);
          if (slot.isPast) throw Conflict('That slot time has already passed', ERROR_CODES.SLOT_TIME_PASSED);
        }
        const [occupied] = await tx.db.select().from(tx.c.slots).where(and(eq(tx.c.slots.dayId, day.id), eq(tx.c.slots.slot, slotNumber)));
        if (occupied) throw occupied.appointmentId ? Conflict('That slot was just booked by someone else', ERROR_CODES.SLOT_TAKEN)
          : Conflict('That slot is currently blocked by the organizers', ERROR_CODES.SLOT_BLOCKED);
        const id = makePublicId();
        const [booking] = await tx.db.insert(tx.c.bookings).values({ publicId: id, campaignId: campaign.id, dayId: day.id,
          slot: slotNumber, time: slot.startTime, guardian: guardianName, phone: mobileNumber, pet: petName, applicant,
          consent: consentAcknowledged, consentVersion: 1, source: staff ? 'admin-walkin' : 'public', bookedBy: staff?.accountId,
          ticketRef: id, createdAt: at, updatedAt: at }).onConflictDoNothing().returning();
        if (!booking) throw Conflict('An active appointment already exists for this pet and mobile number.', ERROR_CODES.DUPLICATE_APPOINTMENT);
        const [claim] = await tx.db.insert(tx.c.claims).values({ appointmentId: booking.id, campaignId: campaign.id,
          reference: paymentReference, normalized, amount: campaign.fee, status: 'Pending Verification', active: true,
          attested: paymentConfirmedByUser, createdAt: at }).onConflictDoNothing().returning();
        if (!claim) throw Conflict('This bKash reference is already used on another active appointment.', ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE);
        await holdSlot(tx, campaign, day, booking, at);
        if (!campaign.durationLocked) await tx.db.update(tx.c.campaigns).set({ durationLocked: true }).where(eq(tx.c.campaigns.id, campaign.id));
        await tx.db.insert(tx.c.history).values({ appointmentId: booking.id, seq: 0, action: 'Registered', status: 'Pending', actor: staff?.accountId, at });
        await tx.db.insert(tx.c.intents).values({ appointmentId: booking.id, event: 'Registration received', revision: 0, at });
        const receipt = { id, appointmentDate, appointmentTime: slot.startTime, slotNumber, bookingStatus: 'Pending' as const };
        if (keyHash) await tx.db.insert(tx.c.operations).values({ campaignId: campaign.id, scope, keyHash,
          fingerprint, appointmentId: booking.id, receipt });
        return staff ? appointmentView({ booking, day: day.day, claim, decision: null }, campaign) : receipt;
      });
    } catch (error) {
      if (!keyHash || !isUncertain(error)) throw error;
      try {
        const original = await repository.read(async (base) => {
          const tx = campaignScope(base);
          if (staff) await accountFor(tx, staff, 'staff');
          const campaign = await findCampaign(tx, slug, { inactive: true });
          const previous = await replay(tx, campaign);
          return previous && staff ? appointmentView(await getBooking(tx, campaign, previous.id), campaign) : previous;
        });
        if (original) return original;
      } catch (readError) {
        if (!isUncertain(readError)) throw readError;
      }
      throw Conflict('Booking result is unknown. Retry using the same request token.', ERROR_CODES.WORKFLOW_CONFLICT);
    }
  }

  function change(staff: CommerceSession, slug: string, id: string, action: 'status' | 'verify' | 'reject' | 'notes' | 'archive', raw?: unknown) {
    return commerceWrite(repository, async (base) => {
      const tx = campaignScope(base);
      const operator = await accountFor(tx, staff, 'staff', true);
      const campaign = await findCampaign(tx, slug, { lock: true });
      const old = await getBooking(tx, campaign, id);
      const { booking, claim } = old;
      const { c, db } = tx;
      const at = clock();
      if (action === 'notes') {
        const input = updateNotesSchema.parse(raw);
        const [updated] = await db.update(c.bookings).set({ notes: input.notes, updatedAt: at }).where(eq(c.bookings.id, booking.id)).returning();
        return appointmentView({ ...old, booking: updated }, campaign);
      }
      const state = { bookingStatus: booking.status, paymentStatus: claim?.status ?? undefined, isActive: booking.active };
      let next = booking.status;
      let event: string | undefined;
      const revision = booking.revision + 1;
      if (action === 'verify' || action === 'reject') {
        if (claim?.status !== 'Pending Verification') throw Conflict('Appointment payment is no longer awaiting verification', ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
        if (!canResolveAppointmentPayment(state) || !claim.reference || claim.amount == null)
          throw BadRequest('This booking is no longer eligible for payment review');
        const outcome = action === 'verify' ? 'Verified' : 'Rejected';
        next = action === 'verify' ? 'Confirmed' : 'Cancelled';
        event = action === 'verify' ? 'Payment verified and ticket eligible' : 'Payment rejected';
        await db.insert(c.decisions).values({ appointmentId: booking.id, outcome, staffId: operator.id,
          staffPublicId: operator.publicId, at, reason: action === 'reject' ? rejectPaymentSchema.parse(raw).reason ?? '' : null });
        await db.update(c.claims).set({ status: outcome, active: next !== 'Cancelled' }).where(eq(c.claims.appointmentId, booking.id));
      } else if (action === 'status') {
        next = updateStatusSchema.parse(raw).bookingStatus;
        if (next === 'Cancelled' && next === booking.status) return appointmentView(old, campaign);
        if (!appointmentStatusActions(state).includes(next)) throw BadRequest(`Cannot move an appointment from ${booking.status} to ${next} with its current payment status`);
        if (booking.status === 'Cancelled') {
          const day = await findDay(tx, campaign, old.day);
          if (day.closed) throw Conflict('Bookings are closed for this day', ERROR_CODES.DAY_CLOSED);
          const slot = slotTime(campaign, day, booking.slot, at);
          if (slot.isPast) throw Conflict('That slot time has already passed', ERROR_CODES.SLOT_TIME_PASSED);
          if (slot.startTime !== booking.time) throw Conflict('The original appointment time no longer matches this slot', ERROR_CODES.CAPACITY_CONFLICT);
          await holdSlot(tx, campaign, day, booking, at);
        }
        event = `Status ${next}`;
      }
      const active = next !== 'Cancelled' && action !== 'archive';
      if (!active) await db.delete(c.slots).where(eq(c.slots.appointmentId, booking.id));
      if (claim && action !== 'verify' && action !== 'reject')
        await db.update(c.claims).set({ active }).where(eq(c.claims.appointmentId, booking.id));
      await db.update(c.bookings).set({ status: next, active, archived: action === 'archive', revision, updatedAt: at }).where(eq(c.bookings.id, booking.id));
      await db.insert(c.history).values({ appointmentId: booking.id, seq: revision, action: event ?? 'Archived', status: next, actor: operator.id, at });
      if (event) await db.insert(c.intents).values({ appointmentId: booking.id, event, revision, at });
      return action === 'archive' ? undefined : appointmentView(await getBooking(tx, campaign, id), campaign);
    });
  }

  return {
    register: (slug: string, raw: unknown, token?: string) => submit(slug, raw, token),
    walkIn: (staff: CommerceSession, slug: string, raw: unknown, token?: string) => submit(slug, raw, token, staff),
    status: (staff: CommerceSession, slug: string, id: string, raw: unknown) => change(staff, slug, id, 'status', raw),
    verify: (staff: CommerceSession, slug: string, id: string) => change(staff, slug, id, 'verify'),
    reject: (staff: CommerceSession, slug: string, id: string, raw: unknown = {}) => change(staff, slug, id, 'reject', raw),
    notes: (staff: CommerceSession, slug: string, id: string, raw: unknown) => change(staff, slug, id, 'notes', raw),
    archive: (staff: CommerceSession, slug: string, id: string) => change(staff, slug, id, 'archive'),
  };
}

export function campaignReferenceLookup(repository: CommerceRepository) {
  return (normalized: string) => repository.read(async (base) => {
    const { db, c } = campaignScope(base);
    const [match] = await db.select({ id: c.claims.appointmentId }).from(c.claims)
      .where(and(eq(c.claims.normalized, normalizeShopReference(normalized)), or(eq(c.claims.active, true), eq(c.claims.status, 'Verified')))).limit(1);
    return Boolean(match);
  });
}

export async function shopReferenceNeedsReview(tx: CampaignScope, normalized: string) {
  const [match] = await tx.db.select({ id: tx.s.claims.orderId }).from(tx.s.claims)
    .where(and(eq(tx.s.claims.normalized, normalized), or(eq(tx.s.claims.active, true), eq(tx.s.claims.status, 'Verified')))).limit(1);
  const [otherCampaign] = await tx.db.select({ id: tx.c.claims.appointmentId }).from(tx.c.claims)
    .where(and(eq(tx.c.claims.normalized, normalized), sql`${tx.c.claims.status} = 'Verified'`)).limit(1);
  return !!(match || otherCampaign);
}

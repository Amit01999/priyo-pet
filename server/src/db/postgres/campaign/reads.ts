import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { BOOKING_STATUS, PAYMENT_STATUS } from '../../../config/constants.js';
import { dhakaDateTimeToUtc, todayInDhaka } from '../../../config/timezone.js';
import { canDownloadTicket } from '../../../domain/paymentWorkflow.js';
import { Forbidden } from '../../../errors/httpErrors.js';
import { buildCsv, buildXlsx } from '../../../services/export.service.js';
import { generateTicketPdf } from '../../../services/pdf.service.js';
import { buildPageResult } from '../../../utils/pagination.js';
import { exportQuerySchema, listAppointmentsQuerySchema, type ListAppointmentsQuery } from '../../../validators/appointment.validators.js';
import { accountFor, bdt, escapeLike, type CommerceRepository, type CommerceSession } from '../commerce/repository.js';
import { appointmentRows, appointmentView, getBooking, shopReferenceNeedsReview } from './appointments.js';
import { campaignScope, campaignView, capacityOf, daysOf, findCampaign, slotTime, type Campaign, type CampaignScope } from './schedule.js';

function filter(tx: CampaignScope, campaign: Campaign, input: Omit<ListAppointmentsQuery, 'page' | 'limit'>) {
  const { bookings: p, claims: c, days: d } = tx.c;
  const search = input.search && escapeLike(input.search);
  const field = { createdAt: p.createdAt, appointmentDate: d.day, guardianName: p.guardian, bookingStatus: p.status }[input.sortBy];
  const sort = input.sortOrder === 'asc' ? asc : desc;
  return { where: and(eq(p.campaignId, campaign.id), eq(p.archived, false), input.status ? eq(p.status, input.status) : undefined,
    input.paymentStatus ? eq(c.status, input.paymentStatus) : undefined, input.date ? eq(d.day, input.date) : undefined,
    search ? or(ilike(p.guardian, search), ilike(p.pet, search), ilike(p.phone, search), ilike(c.reference, search),
      sql`${p.applicant}->>'alternateMobileNumber' ILIKE ${search}`, sql`${p.applicant}->>'email' ILIKE ${search}`,
      sql`${p.applicant}->>'breed' ILIKE ${search}`, sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(${p.applicant}->'animalType') a(value) WHERE a.value ILIKE ${search})`) : undefined),
    order: [sort(field), sort(p.publicId)] as const };
}

export function campaignReads(repository: CommerceRepository, clock = () => new Date()) {
  function scoped<T>(staff: CommerceSession, slug: string, work: (tx: CampaignScope, campaign: Campaign) => Promise<T>, inactive = false) {
    return repository.read(async (base) => {
      const tx = campaignScope(base);
      await accountFor(tx, staff, 'staff');
      return work(tx, await findCampaign(tx, slug, { inactive }));
    });
  }
  function ticket(staff: CommerceSession, slug: string, id: string) {
    return scoped(staff, slug, async (tx, campaign) => {
      const appointment = appointmentView(await getBooking(tx, campaign, id), campaign);
      if (!canDownloadTicket(appointment)) throw Forbidden('A ticket is available for a verified, confirmed or completed booking');
      return { appointment, campaign: campaignView(campaign, await daysOf(tx, campaign), '') };
    });
  }
  return {
    campaigns: (staff: CommerceSession) => repository.read(async (base) => {
      const tx = campaignScope(base);
      await accountFor(tx, staff, 'staff');
      const rows = await tx.db.select({ _id: tx.c.campaigns.publicId, slug: tx.c.campaigns.slug, title: tx.c.campaigns.title,
        isActive: tx.c.campaigns.active, day: tx.c.days.day }).from(tx.c.campaigns)
        .leftJoin(tx.c.days, and(eq(tx.c.days.campaignId, tx.c.campaigns.id), eq(tx.c.days.configured, true)))
        .orderBy(asc(tx.c.campaigns.slug), asc(tx.c.days.day));
      const byId = new Map<string, { _id: string; slug: string; title: string; isActive: boolean; dates: string[] }>();
      for (const { day, ...row } of rows) {
        const entry = byId.get(row._id) ?? { ...row, dates: [] };
        if (day) entry.dates.push(day);
        byId.set(row._id, entry);
      }
      return [...byId.values()];
    }),
    list: (staff: CommerceSession, slug: string, raw: unknown) => scoped(staff, slug, async (tx, campaign) => {
      const q = listAppointmentsQuerySchema.parse(raw);
      const { where, order } = filter(tx, campaign, q);
      const [count] = await tx.db.select({ n: sql<number>`count(*)::int` }).from(tx.c.bookings)
        .innerJoin(tx.c.days, eq(tx.c.days.id, tx.c.bookings.dayId)).leftJoin(tx.c.claims, eq(tx.c.claims.appointmentId, tx.c.bookings.id)).where(where);
      const page = await appointmentRows(tx).where(where).orderBy(...order).limit(q.limit).offset((q.page - 1) * q.limit);
      return buildPageResult(page.map((row) => appointmentView(row, campaign)), count.n, q.page, q.limit);
    }),
    detail: (staff: CommerceSession, slug: string, id: string) => scoped(staff, slug, async (tx, campaign) => {
      const record = await getBooking(tx, campaign, id);
      const view = appointmentView(record, campaign);
      const paymentReferenceNeedsReview = record.claim?.status === 'Pending Verification' && record.claim.normalized
        ? await shopReferenceNeedsReview(tx, record.claim.normalized) : undefined;
      return { ...view, paymentReferenceNeedsReview };
    }),
    ticket,
    async ticketPdf(staff: CommerceSession, slug: string, id: string) {
      const data = await ticket(staff, slug, id);
      return generateTicketPdf(data.appointment, data.campaign);
    },
    async export(staff: CommerceSession, slug: string, raw: unknown) {
      const input = exportQuerySchema.parse(raw);
      const rows = await scoped(staff, slug, async (tx, campaign) => {
        const { where, order } = filter(tx, campaign, input);
        return (await appointmentRows(tx).where(where).orderBy(...order)).map((row) => appointmentView(row, campaign));
      });
      const filename = `appointments-${slug.toLowerCase()}-${todayInDhaka()}.${input.format}`;
      return input.format === 'csv' ? { filename, content: '\uFEFF' + buildCsv(rows), type: 'text/csv; charset=utf-8' }
        : { filename, content: await buildXlsx(rows), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    },
    dashboard: (staff: CommerceSession, slug: string) => scoped(staff, slug, async (tx, campaign) => {
      const { db, c } = tx;
      const now = clock();
      const today = new Date(now.getTime() + 21_600_000).toISOString().slice(0, 10);
      const groups = await db.select({ booking: c.bookings.status, payment: c.claims.status, n: sql<number>`count(*)::int`,
        fee: sql<string>`coalesce(sum(${c.claims.amount}),0)::text` }).from(c.bookings)
        .leftJoin(c.claims, eq(c.claims.appointmentId, c.bookings.id))
        .where(and(eq(c.bookings.campaignId, campaign.id), eq(c.bookings.archived, false))).groupBy(c.bookings.status, c.claims.status);
      const byStatus = Object.fromEntries(BOOKING_STATUS.map((status) => [status, 0]));
      const byPaymentStatus = Object.fromEntries(PAYMENT_STATUS.map((status) => [status, 0]));
      let totalApplications = 0;
      let gross = 0n;
      for (const { booking, payment, n, fee } of groups) {
        byStatus[booking] += n;
        if (payment) byPaymentStatus[payment] += n;
        if (payment === 'Verified') gross += BigInt(fee);
        totalApplications += n;
      }
      const slots = await db.select().from(c.slots).where(eq(c.slots.campaignId, campaign.id));
      const dayBreakdown = (await daysOf(tx, campaign)).map((day) => {
        const claims = slots.filter((row) => row.dayId === day.id);
        const booked = claims.filter((row) => row.appointmentId !== null).length;
        const assigned = new Set(claims.map((row) => row.slot));
        const capacity = capacityOf(campaign, day);
        let remaining = 0;
        // Once today's schedule is past, every surviving reservation still counts historically.
        if (dhakaDateTimeToUtc(day.day, '23:59') >= now)
          for (let slot = 1; slot <= capacity; slot++) if (!assigned.has(slot) && !slotTime(campaign, day, slot, now).isPast) remaining++;
        return { date: day.day, capacity, booked, blocked: claims.length - booked, remaining };
      });
      return { totalApplications, byStatus, byPaymentStatus, todaysAppointments: dayBreakdown.find((day) => day.date === today)?.booked ?? 0,
        today, dayBreakdown, grossVerifiedFees: bdt(gross) };
    }),
    reconciliation: (staff: CommerceSession, slug: string) => scoped(staff, slug, async (tx, campaign) => {
      const { db, c } = tx;
      const counts = await db.select({ date: c.days.day, status: c.bookings.status, payment: c.claims.status,
        n: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${c.bookings.active})::int`,
        totalMinor: sql<string>`coalesce(sum(${c.claims.amount}),0)::text`, verifiedMinor: sql<string>`coalesce(sum(${c.claims.amount}) filter (where ${c.claims.status} = 'Verified'),0)::text`,
      }).from(c.bookings).innerJoin(c.days, eq(c.days.id, c.bookings.dayId)).leftJoin(c.claims, eq(c.claims.appointmentId, c.bookings.id))
        .where(eq(c.bookings.campaignId, campaign.id)).groupBy(c.days.day,c.bookings.status,c.claims.status);
      return { counts, references: await db.select({ id: c.bookings.publicId, ticket: c.bookings.ticketRef }).from(c.bookings).where(eq(c.bookings.campaignId, campaign.id)),
        blocks: await db.$count(c.slots, and(eq(c.slots.campaignId, campaign.id), sql`${c.slots.appointmentId} IS NULL`)),
        duplicates: await db.select({ normalized: c.claims.normalized, n: sql<number>`count(*)::int` }).from(c.claims)
          .where(and(eq(c.claims.campaignId, campaign.id), sql`${c.claims.normalized} IS NOT NULL`))
          .groupBy(c.claims.normalized).having(sql`count(*) > 1`),
        exceptions: await db.select({ source: c.exceptions.source, reason: c.exceptions.reason }).from(c.exceptions).where(eq(c.exceptions.campaignId, campaign.id)) };
    }, true),
  };
}

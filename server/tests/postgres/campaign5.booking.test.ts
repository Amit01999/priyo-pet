import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { createCampaign5Fixture, day, secondDay, inputFor, nonce, now, receipt, type Campaign5Fixture } from './campaign5Fixture.js';
import { campaignAppointments, campaignReferenceLookup } from '../../src/db/postgres/campaign/appointments.js';
import { commerceOrderReads } from '../../src/db/postgres/sales/reads.js';
import { commerceCheckout } from '../../src/db/postgres/sales/checkout.js';
import { submission } from './salesFixture.js';
import { simple } from './commerceFixture.js';

let f: Campaign5Fixture;
beforeAll(async () => { f = await createCampaign5Fixture(); });
afterAll(() => f?.cleanup());

it('publishes an exact fee, immutable receipt and one set of related records for repeated submissions', async () => {
  const c = await f.campaign('receipt-replay', { feeBdt: '70.25' });
  const raw = inputFor('Receipt pet', 1);
  const token = nonce();
  const before = await f.count();
  const submitted = receipt(await f.appointments.register(c.slug, { ...raw, paymentAmount: 1, bookingStatus: 'Confirmed' }, token));
  expect(submitted).toEqual({ id: expect.stringMatching(/^[a-f\d]{24}$/), appointmentDate: day, appointmentTime: '09:00', slotNumber: 1, bookingStatus: 'Pending' });
  const count = await f.count();
  for (const field of ['bookings', 'claims', 'slots', 'history', 'intents', 'requests'] as const) expect(count[field] - before[field]).toBe(1);
  expect(await f.appointments.register(c.slug, raw, token)).toEqual(submitted);
  await expect(f.appointments.register(c.slug, { ...raw, guardianName: 'Other applicant' }, token)).rejects.toMatchObject({ statusCode: 409 });
  expect(await f.count()).toEqual(count);
  const details = await f.reads.detail(f.staff, c.slug, submitted.id);
  expect(details).toMatchObject({ paymentAmount: 70.25, paymentStatus: 'Pending Verification' });
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(2);
  await expect(f.reads.ticket(f.staff, c.slug, submitted.id)).rejects.toMatchObject({ statusCode: 403 });
});

it('enforces windows, local dates and daily limits and preserves the existing staff walk-in exception', async () => {
  const c = await f.campaign('walk-ins', { registrationOpensAt: new Date('2027-01-07T00:00:00Z') });
  await f.schedule.dayStatus(f.staff, c.slug, { date: day, status: 'closed' });
  await f.schedule.dayCapacity(f.staff, c.slug, { date: day, capacity: 1 });
  await expect(f.appointments.register(c.slug, inputFor('Public closed', 1))).rejects.toMatchObject({ errorCode: 'REGISTRATION_CLOSED' });
  await expect(f.appointments.walkIn(f.staff, c.slug, inputFor('Out of range', 2))).rejects.toMatchObject({ errorCode: 'SLOT_OUT_OF_RANGE' });
  await expect(f.appointments.walkIn(f.staff, c.slug, inputFor('Impossible date', 1, '2027-02-29'))).rejects.toThrow();
  await expect(f.appointments.walkIn(f.owner, c.slug, inputFor('Wrong principal', 1))).rejects.toMatchObject({ statusCode: 403 });
  expect(await f.appointments.walkIn(f.staff, c.slug, { ...inputFor('Walk-in fixture', 1), bookingStatus: 'Confirmed' })).toMatchObject({
    bookingStatus: 'Pending', source: 'admin-walkin', paymentStatus: 'Pending Verification' });
  await expect(f.schedule.configure(f.staff, c.slug, { dailyStartTime: '10:00' })).rejects.toMatchObject({ errorCode: 'CAPACITY_CONFLICT' });
  await expect(f.schedule.configure(f.staff, c.slug, { slotDurationMinutes: 30 })).rejects.toMatchObject({ errorCode: 'DURATION_LOCKED' });
  await expect(f.schedule.configure(f.staff, c.slug, { dates: [secondDay] })).rejects.toMatchObject({ errorCode: 'CAPACITY_CONFLICT' });
  const archived = await f.campaign('inactive-case', { isActive: false });
  await expect(f.schedule.detail(archived.slug)).rejects.toMatchObject({ statusCode: 404 });
  expect(await f.schedule.detail(archived.slug, f.staff)).toMatchObject({ isActive: false });
  const revised = await f.campaign('changed-time-reopen');
  const original = receipt(await f.appointments.register(revised.slug, inputFor('Reopen snapshot', 1)));
  await f.appointments.status(f.staff, revised.slug, original.id, { bookingStatus: 'Cancelled' });
  await f.schedule.configure(f.staff, revised.slug, { dailyStartTime: '10:00' });
  await expect(f.appointments.status(f.staff, revised.slug, original.id, { bookingStatus: 'Pending' })).rejects.toMatchObject({ errorCode: 'CAPACITY_CONFLICT' });
});

it('isolates all appointment actions and keeps verified payment intact through cancellation and reopening', async () => {
  const c = await f.campaign('ticket-scope');
  const other = await f.campaign('other-ticket-scope');
  const { id } = receipt(await f.appointments.register(c.slug, inputFor('Ticket pet', 1)));
  await expect(f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Confirmed' })).rejects.toMatchObject({ statusCode: 400 });
  await expect(f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Completed' })).rejects.toMatchObject({ statusCode: 400 });
  for (const action of [() => f.reads.detail(f.staff, other.slug, id), () => f.reads.ticket(f.staff, other.slug, id),
    () => f.appointments.notes(f.staff, other.slug, id, { notes: 'cross-campaign' }), () => f.appointments.verify(f.staff, other.slug, id),
    () => f.appointments.reject(f.staff, other.slug, id), () => f.appointments.archive(f.staff, other.slug, id)])
    await expect(action()).rejects.toMatchObject({ statusCode: 404 });
  await expect(f.reads.list(f.owner, c.slug, {})).rejects.toMatchObject({ statusCode: 403 });
  const approved = await f.appointments.verify(f.staff, c.slug, id);
  expect(approved).toMatchObject({ paymentStatus: 'Verified', bookingStatus: 'Confirmed', verifiedAt: now });
  expect((await f.reads.ticketPdf(f.staff, c.slug, id)).subarray(0, 4).toString()).toBe('%PDF');
  await expect(f.appointments.verify(await f.member('staff'), c.slug, id)).rejects.toMatchObject({ statusCode: 409 });
  await f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Cancelled' });
  await expect(f.reads.ticket(f.staff, c.slug, id)).rejects.toMatchObject({ statusCode: 403 });
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(3);
  await f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Pending' });
  await f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Confirmed' });
  await f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Completed' });
  expect(await f.reads.detail(f.staff, c.slug, id)).toMatchObject({ bookingStatus: 'Completed', paymentStatus: 'Verified',
    verifiedBy: approved && 'verifiedBy' in approved ? approved.verifiedBy : undefined });
  expect((await f.reads.dashboard(f.staff, c.slug)).byStatus.Completed).toBe(1);
});

it('releases capacity on rejection, preserves attribution, and permits a later valid booking', async () => {
  const c = await f.campaign('rejection-reuse', { maxSlotsPerDay: 1 });
  const raw = inputFor('Rejected pet', 1);
  const { id } = receipt(await f.appointments.register(c.slug, raw));
  const saved = await f.appointments.reject(f.staff, c.slug, id, { reason: 'Synthetic review' });
  expect(saved).toMatchObject({ bookingStatus: 'Cancelled', paymentStatus: 'Rejected', paymentRejectionReason: 'Synthetic review' });
  await expect(f.appointments.reject(f.staff, c.slug, id)).rejects.toMatchObject({ statusCode: 409 });
  await expect(f.appointments.status(f.staff, c.slug, id, { bookingStatus: 'Pending' })).rejects.toMatchObject({ statusCode: 400 });
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(1);
  const replacement = receipt(await f.appointments.register(c.slug, { ...raw, paymentReference: 'new-reference' }));
  expect(replacement.id).not.toBe(id);
});

it('uses a single filter for paginated lists, Bengali CSV and Excel exports with escaped cells', async () => {
  const c = await f.campaign('export-campaign');
  const other = await f.campaign('export-other');
  for (const [index, pet] of ['মিনি', 'English Pet', 'অন্য'].entries())
    await f.appointments.register(c.slug, { ...inputFor(pet, index + 1), guardianName: '=SUM(123) অভিভাবক', paymentReference: index < 2 ? `EXPORT-${index}` : 'SEPARATE' });
  await f.appointments.register(other.slug, { ...inputFor('Different campaign', 1), paymentReference: 'EXPORT-foreign' });
  const filter = { search: 'export-', status: 'Pending', paymentStatus: 'Pending Verification', date: day };
  expect(await f.reads.list(f.staff, c.slug, { ...filter, limit: '1' })).toMatchObject({ total: 2, totalPages: 2 });
  const csv = await f.reads.export(f.staff, c.slug, filter);
  expect(csv.content).toContain("'=SUM(123) অভিভাবক");
  expect(csv.content).toContain('মিনি');
  expect(csv.content).toContain('English Pet');
  expect(csv.content).not.toContain('EXPORT-foreign');
  const xlsx = await f.reads.export(f.staff, c.slug, { ...filter, format: 'xlsx' });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(xlsx.content as ExcelJS.Buffer);
  const rows = book.getWorksheet('Appointments')!;
  expect(rows.rowCount).toBe(3);
  expect(rows.getCell(2, 1).value).toBe("'=SUM(123) অভিভাবক");
  expect(rows.getCell(2, 22).value).toBe(70);
  await expect(f.reads.export(f.owner, c.slug, filter)).rejects.toMatchObject({ statusCode: 403 });
});

it('detects references both ways after simultaneous claims without automatically rejecting either flow', async () => {
  const c = await f.campaign('reciprocal-evidence');
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Cross-flow test product' });
  await f.cart.add(f.owner, { productId: p._id, quantity: 1 });
  const [claim, order] = await Promise.all([f.appointments.register(c.slug, { ...inputFor('Cross-flow pet', 1), paymentReference: ' cAsE-ref-27 ' }),
    commerceCheckout(f.repo).submit(f.owner, submission('CASE-REF-27'))]);
  const lookup = campaignReferenceLookup(f.repo);
  expect(await lookup('case-ref-27')).toBe(true);
  expect(await commerceOrderReads(f.repo, lookup).staffDetail(f.staff, order._id)).toMatchObject({ paymentReferenceNeedsReview: true });
  expect(await f.reads.detail(f.staff, c.slug, receipt(claim).id)).toMatchObject({ paymentReferenceNeedsReview: true });
  await f.appointments.reject(f.staff, c.slug, receipt(claim).id);
  expect(await lookup(' case-ref-27 ')).toBe(false);
});

it('recovers a lost reply and a terminated transaction without leaking identity or duplicating intents', async () => {
  const c = await f.campaign('interrupted-connection');
  const token = nonce();
  const raw = inputFor('Interrupted case', 1);
  const before = await f.count();
  const uncommitted = campaignAppointments({ read: f.repo.read, transact(work) {
    return f.repo.transact(async (scope) => {
      const value = await work(scope);
      const pid = await scope.db.execute<{ pid: number }>(sql`select pg_backend_pid() pid`);
      await f.pool.query('select pg_terminate_backend($1)', [pid.rows[0].pid]);
      return value;
    });
  } }, () => now);
  await expect(uncommitted.register(c.slug, raw, token)).rejects.toMatchObject({ statusCode: 409 });
  expect(await f.count()).toEqual(before);
  const lostAck = campaignAppointments({ read: f.repo.read, async transact(work) {
    await f.repo.transact(work);
    throw Object.assign(new Error('Connection terminated after commit'), { code: 'ECONNRESET' });
  } }, () => now);
  const recovered = await lostAck.register(c.slug, raw, token);
  expect(await f.appointments.register(c.slug, raw, token)).toEqual(recovered);
  expect((await f.count()).intents - before.intents).toBe(1);
});

it.each(['campaign_payment_claims', 'campaign_notification_intents'] as const)('rolls back booking and capacity if writing %s fails', async (table) => {
  const c = await f.campaign(`failure-${table.replaceAll('_', '-')}`);
  const before = await f.count();
  const path = `"${f.campaignNs}"`;
  await f.pool.query(`CREATE OR REPLACE FUNCTION ${path}.fixture_failure() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic insert failure'; END; $$;
    CREATE TRIGGER fixture_failure BEFORE INSERT ON ${path}.${table} FOR EACH ROW EXECUTE FUNCTION ${path}.fixture_failure()`);
  try { await expect(f.appointments.register(c.slug, inputFor('Rollback pet', 1), nonce())).rejects.toThrow(); }
  finally { await f.pool.query(`DROP TRIGGER fixture_failure ON ${path}.${table}`); }
  expect(await f.count()).toEqual(before);
  expect((await f.schedule.availability(c.slug, day)).remaining).toBe(3);
  expect(await f.db.$count(f.c.bookings, eq(f.c.bookings.campaignId, c.id))).toBe(0);
});

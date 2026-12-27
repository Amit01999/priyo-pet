import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Appointment } from '../../src/models/Appointment.model.js';
import { notificationProvider } from '../../src/notifications/index.js';
import { createAppointment, getAppointmentById, updateAppointmentStatus } from '../../src/services/appointment.service.js';
import { createAppointmentSchema } from '../../src/validators/appointment.validators.js';
import { rejectPayment, verifyPayment } from '../../src/services/payment.service.js';
import { blockSlot, unblockSlot } from '../../src/services/slotAdmin.service.js';
import { createTestAdmin, createTestCampaign, validAppointmentPayload } from '../helpers/factories.js';

afterEach(() => vi.restoreAllMocks());

async function booking() {
  const campaign = await createTestCampaign();
  const appointment = await createAppointment(
    campaign, createAppointmentSchema.parse(validAppointmentPayload({ appointmentDate: campaign.dates[0] })), { source: 'public' }
  );
  return { campaign, campaignId: String(campaign._id), id: String(appointment._id) };
}

describe('Phase 2A campaign payments', () => {
  it('blocks generic confirmation and completion without verified payment', async () => {
    const { campaignId, id } = await booking();
    await expect(updateAppointmentStatus(campaignId, id, 'Confirmed')).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateAppointmentStatus(campaignId, id, 'Completed')).rejects.toMatchObject({ statusCode: 400 });
    await Appointment.updateOne({ _id: id }, { bookingStatus: 'Confirmed' });
    await expect(updateAppointmentStatus(campaignId, id, 'Completed')).rejects.toMatchObject({ statusCode: 400 });
    const { admin } = await createTestAdmin();
    await expect(verifyPayment(campaignId, id, admin.id)).resolves.toMatchObject({
      bookingStatus: 'Confirmed', paymentStatus: 'Verified', verifiedBy: admin._id, verifiedAt: expect.any(Date),
    });
    await expect(updateAppointmentStatus(campaignId, id, 'Completed')).resolves.toMatchObject({ bookingStatus: 'Completed' });
    await expect(updateAppointmentStatus(campaignId, id, 'Cancelled')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('reopens only when the slot is available and retains the original verified payment', async () => {
    const { campaign, campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    const verified = await verifyPayment(campaignId, id, admin.id);
    await updateAppointmentStatus(campaignId, id, 'Cancelled');
    await blockSlot(campaign, verified.appointmentDate, verified.slotNumber, 'held by staff', admin.id);
    await expect(updateAppointmentStatus(campaignId, id, 'Pending')).rejects.toMatchObject({ errorCode: 'SLOT_BLOCKED' });
    await unblockSlot(campaignId, verified.appointmentDate, verified.slotNumber);
    await expect(updateAppointmentStatus(campaignId, id, 'Pending')).resolves.toMatchObject({
      isActive: true, bookingStatus: 'Pending', paymentStatus: 'Verified', verifiedAt: verified.verifiedAt,
    });
    await expect(updateAppointmentStatus(campaignId, id, 'Confirmed')).resolves.toMatchObject({ bookingStatus: 'Confirmed' });
  });

  it('makes rejected slots available and requires a new booking for a rejected payment', async () => {
    const { campaign, campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    await expect(rejectPayment(campaignId, id, admin.id, 'Test reason')).resolves.toMatchObject({
      paymentStatus: 'Rejected', bookingStatus: 'Cancelled', isActive: false, verifiedBy: admin._id,
      verifiedAt: expect.any(Date), paymentRejectionReason: 'Test reason',
    });
    await expect(updateAppointmentStatus(campaignId, id, 'Pending')).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateAppointmentStatus(campaignId, id, 'Completed')).rejects.toMatchObject({ statusCode: 400 });
    await expect(createAppointment(
      campaign, createAppointmentSchema.parse(validAppointmentPayload({ appointmentDate: campaign.dates[0] })), { source: 'public' }
    )).resolves.toMatchObject({ slotNumber: 1, bookingStatus: 'Pending' });
  });

  it('allows one of two concurrent verifications and sends only one notification', async () => {
    const { campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    const send = vi.spyOn(notificationProvider, 'sendPaymentVerified').mockResolvedValue(undefined);
    const results = await Promise.allSettled([verifyPayment(campaignId, id, admin.id), verifyPayment(campaignId, id, admin.id)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(verifyPayment(campaignId, id, admin.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('resolves a verification and rejection race to one paired outcome', async () => {
    const { campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    const confirmed = vi.spyOn(notificationProvider, 'sendPaymentVerified').mockResolvedValue(undefined);
    const rejected = vi.spyOn(notificationProvider, 'sendPaymentRejected').mockResolvedValue(undefined);
    const results = await Promise.allSettled([verifyPayment(campaignId, id, admin.id), rejectPayment(campaignId, id, admin.id)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const saved = await getAppointmentById(campaignId, id);
    expect([saved.paymentStatus, saved.bookingStatus, saved.isActive]).toEqual(
      confirmed.mock.calls.length ? ['Verified', 'Confirmed', true] : ['Rejected', 'Cancelled', false]
    );
    expect(confirmed.mock.calls.length + rejected.mock.calls.length).toBe(1);
  });

  it('rejects stale verification after an overlapping cancellation', async () => {
    const { campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    const send = vi.spyOn(notificationProvider, 'sendPaymentVerified').mockResolvedValue(undefined);
    const nativeUpdate = Appointment.collection.findOneAndUpdate.bind(Appointment.collection);
    let reachedWrite!: () => void;
    let releaseWrite!: () => void;
    const entered = new Promise<void>(resolve => { reachedWrite = resolve; });
    const release = new Promise<void>(resolve => { releaseWrite = resolve; });
    vi.spyOn(Appointment.collection, 'findOneAndUpdate').mockImplementationOnce(async (...args) => {
      reachedWrite();
      await release;
      return nativeUpdate(...args);
    });
    const verifying = verifyPayment(campaignId, id, admin.id);
    const result = verifying.catch(error => error);
    try {
      await Promise.race([entered, result.then(() => { throw new Error('Verification never reached its write'); })]);
      await updateAppointmentStatus(campaignId, id, 'Cancelled');
    } finally {
      releaseWrite();
      await result;
    }
    expect(await result).toMatchObject({ statusCode: 409 });
    expect(await getAppointmentById(campaignId, id)).toMatchObject({
      paymentStatus: 'Pending Verification', bookingStatus: 'Cancelled', isActive: false,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps a failed write pending and retains a successful verification if its notification fails', async () => {
    const { campaignId, id } = await booking();
    const { admin } = await createTestAdmin();
    const send = vi.spyOn(notificationProvider, 'sendPaymentVerified').mockRejectedValue(new Error('Test SMTP failure'));
    vi.spyOn(Appointment.collection, 'findOneAndUpdate').mockRejectedValueOnce(new Error('Test DB failure'));
    await expect(verifyPayment(campaignId, id, admin.id)).rejects.toThrow('Test DB failure');
    expect(await getAppointmentById(campaignId, id)).toMatchObject({ bookingStatus: 'Pending', paymentStatus: 'Pending Verification' });
    expect(send).not.toHaveBeenCalled();
    await expect(verifyPayment(campaignId, id, admin.id)).resolves.toMatchObject({ bookingStatus: 'Confirmed', paymentStatus: 'Verified' });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(verifyPayment(campaignId, id, admin.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('denies ticket downloads for pending or cancelled bookings and permits a verified completed booking', async () => {
    const app = createApp();
    const { campaign, campaignId, id } = await booking();
    const { admin, email, password } = await createTestAdmin();
    const login = await request(app).post('/api/admin/auth/login').send({ email, password }).expect(200);
    const auth = `Bearer ${login.body.data.accessToken}`;
    const ticket = `/api/admin/campaigns/${campaign.slug}/appointments/${id}/ticket.pdf`;
    await request(app).get(ticket).expect(401);
    await request(app).get(ticket).set('Authorization', auth).expect(403);
    await verifyPayment(campaignId, id, admin.id);
    await updateAppointmentStatus(campaignId, id, 'Cancelled');
    await request(app).get(ticket).set('Authorization', auth).expect(403);
    await updateAppointmentStatus(campaignId, id, 'Pending');
    await updateAppointmentStatus(campaignId, id, 'Confirmed');
    await updateAppointmentStatus(campaignId, id, 'Completed');
    await request(app).get(ticket).set('Authorization', auth).expect('Content-Type', /application\/pdf/).expect(200);
  });
});

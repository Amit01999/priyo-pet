import type { AppointmentDoc } from '../models/Appointment.model.js';
import { getAppointmentById, updateAppointmentWorkflow } from './appointment.service.js';
import { Conflict, BadRequest } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { notificationProvider } from '../notifications/index.js';
import { notifyAfterCommit } from '../notifications/afterCommit.js';
import { canResolveAppointmentPayment } from '../domain/paymentWorkflow.js';

function assertEligible(appointment: AppointmentDoc): void {
  if (appointment.paymentStatus !== 'Pending Verification') {
    throw Conflict('Appointment payment is no longer awaiting verification', ERROR_CODES.PAYMENT_ALREADY_RESOLVED);
  }
  if (!canResolveAppointmentPayment(appointment)) {
    throw BadRequest('This booking is no longer eligible for payment review');
  }
}

export async function verifyPayment(campaignId: string, appointmentId: string, adminId: string): Promise<AppointmentDoc> {
  const current = await getAppointmentById(campaignId, appointmentId);
  assertEligible(current);
  const updated = await updateAppointmentWorkflow(current, {
    paymentStatus: 'Verified',
    bookingStatus: 'Confirmed',
    isActive: true,
    verifiedBy: adminId,
    verifiedAt: new Date(),
  });
  await notifyAfterCommit('appointment payment verified', appointmentId, () => notificationProvider.sendPaymentVerified(updated));
  return updated;
}

export async function rejectPayment(
  campaignId: string,
  appointmentId: string,
  adminId: string,
  reason?: string
): Promise<AppointmentDoc> {
  const current = await getAppointmentById(campaignId, appointmentId);
  assertEligible(current);
  const updated = await updateAppointmentWorkflow(current, {
    paymentStatus: 'Rejected',
    bookingStatus: 'Cancelled',
    isActive: false,
    paymentRejectionReason: reason ?? '',
    verifiedBy: adminId,
    verifiedAt: new Date(),
  });
  await notifyAfterCommit('appointment payment rejected', appointmentId, () => notificationProvider.sendPaymentRejected(updated, reason));
  return updated;
}

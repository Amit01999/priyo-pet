import { describe, expect, it } from 'vitest';
import {
  appointmentStatusActions, canDownloadInvoice, canDownloadTicket, canRejectOrderPayment,
  canResolveAppointmentPayment, canVerifyOrderPayment, orderStatusActions,
} from '../../../server/src/domain/paymentWorkflow';
import { appointmentSubmissionMessage, getCheckoutFailureMessage, getOrderConfirmationMessage, orderSubmissionMessage } from '../../../src/lib/paymentMessages';

describe('Phase 2A payment controls and customer messages', () => {
  it('offers payment review rather than confirmation or a ticket for a pending booking', () => {
    const pending = { bookingStatus: 'Pending', paymentStatus: 'Pending Verification' };
    expect(appointmentStatusActions(pending)).toEqual(['Cancelled']);
    expect(canResolveAppointmentPayment(pending)).toBe(true);
    expect(canDownloadTicket(pending)).toBe(false);
    expect(appointmentStatusActions({ bookingStatus: 'Confirmed', paymentStatus: 'Pending Verification' })).toEqual(['Cancelled']);
    expect(appointmentStatusActions({ bookingStatus: 'Cancelled', paymentStatus: 'Rejected' })).toEqual([]);
    expect(canDownloadTicket({ bookingStatus: 'Completed', paymentStatus: 'Verified' })).toBe(true);
  });

  it('offers only eligible order actions and preserves a paid cancellation invoice', () => {
    const pending = { orderStatus: 'Pending', paymentStatus: 'Pending Verification' };
    expect(orderStatusActions(pending)).toEqual(['Cancelled']);
    expect(canVerifyOrderPayment(pending)).toBe(true);
    expect(canRejectOrderPayment(pending)).toBe(true);
    expect(canDownloadInvoice(pending)).toBe(false);
    expect(orderStatusActions({ orderStatus: 'Processing', paymentStatus: 'Rejected' })).toEqual(['Cancelled']);
    expect(canVerifyOrderPayment({ orderStatus: 'Cancelled', paymentStatus: 'Pending Verification' })).toBe(false);
    expect(canDownloadInvoice({ orderStatus: 'Cancelled', paymentStatus: 'Verified' })).toBe(true);
  });

  it('labels submissions as pending and makes no claim about email dispatch', () => {
    expect(appointmentSubmissionMessage.title).toContain('জমা');
    expect(appointmentSubmissionMessage.body).toContain('অপেক্ষমাণ');
    const pending = getOrderConfirmationMessage({ orderStatus: 'Pending', paymentStatus: 'Pending Verification' });
    expect(pending.body).toContain('পেমেন্ট যাচাইয়ের অপেক্ষায়');
    expect(orderSubmissionMessage).toContain(pending.body);
    expect(getOrderConfirmationMessage({ orderStatus: 'Approved', paymentStatus: 'Verified' }).title).toBe('পেমেন্ট যাচাই হয়েছে');
    expect(getOrderConfirmationMessage({ orderStatus: 'Cancelled', paymentStatus: 'Rejected' }).body).toBe('পেমেন্টের তথ্য যাচাই করা যায়নি।');
    expect(getOrderConfirmationMessage({ orderStatus: 'Delivered', paymentStatus: 'Verified' }).title).toBe('অর্ডার ডেলিভারি হয়েছে');
    expect(getOrderConfirmationMessage({ orderStatus: 'Cancelled', paymentStatus: 'Verified' }).body).toContain('অর্থ ফেরতের তথ্য নয়');
    expect(JSON.stringify([appointmentSubmissionMessage, pending])).not.toMatch(/ইমেইল|পাঠানো হয়েছে/);
  });

  it('localizes checkout failures without claiming that a pending order succeeded', () => {
    expect(getCheckoutFailureMessage('OUT_OF_STOCK','bn-BD')).toContain('মজুত');
    expect(getCheckoutFailureMessage('CHECKOUT_QUOTE_CHANGED','en-BD')).toContain('updated total');
    expect(getCheckoutFailureMessage('CHECKOUT_IN_PROGRESS','bn-BD')).toContain('প্রক্রিয়াধীন');
    expect(getCheckoutFailureMessage('RELEASE_READ_ONLY','en-BD')).toContain('unavailable');
    expect(getCheckoutFailureMessage('constructor','en-BD')).toBe(getCheckoutFailureMessage(undefined,'en-BD'));
  });
});

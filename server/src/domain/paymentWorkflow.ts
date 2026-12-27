import type { BookingStatus, OrderStatus } from '../config/constants.js';

type AppointmentState = { bookingStatus: string; paymentStatus?: string; isActive?: boolean };
type OrderState = { orderStatus: string; paymentStatus?: string; isActive?: boolean };

export function appointmentStatusActions(appointment: AppointmentState): BookingStatus[] {
  const { bookingStatus, paymentStatus } = appointment;
  if (bookingStatus === 'Cancelled') {
    return paymentStatus === 'Pending Verification' || paymentStatus === 'Verified' ? ['Pending'] : [];
  }
  if (appointment.isActive === false) return [];
  if (bookingStatus === 'Pending') return paymentStatus === 'Verified' ? ['Confirmed', 'Cancelled'] : ['Cancelled'];
  if (bookingStatus === 'Confirmed') return paymentStatus === 'Verified' ? ['Completed', 'Cancelled'] : ['Cancelled'];
  return [];
}

export function canResolveAppointmentPayment(appointment: AppointmentState): boolean {
  return appointment.isActive !== false && appointment.paymentStatus === 'Pending Verification' &&
    (appointment.bookingStatus === 'Pending' || appointment.bookingStatus === 'Confirmed');
}

export function canDownloadTicket(appointment: AppointmentState): boolean {
  return appointment.paymentStatus === 'Verified' &&
    (appointment.bookingStatus === 'Confirmed' || appointment.bookingStatus === 'Completed');
}

export function orderStatusActions(order: OrderState): OrderStatus[] {
  if (order.isActive === false) return [];
  const verified = order.paymentStatus === 'Verified';
  switch (order.orderStatus) {
    case 'Pending': return verified ? ['Approved', 'Cancelled'] : ['Cancelled'];
    case 'Approved': return verified ? ['Processing', 'Cancelled'] : ['Cancelled'];
    case 'Processing': return verified ? ['Shipped', 'Cancelled'] : ['Cancelled'];
    case 'Shipped': return verified ? ['Delivered'] : [];
    default: return [];
  }
}

export function canVerifyOrderPayment(order: OrderState): boolean {
  return order.isActive !== false && order.paymentStatus === 'Pending Verification' &&
    (order.orderStatus === 'Pending' || order.orderStatus === 'Approved');
}

export function canRejectOrderPayment(order: OrderState): boolean {
  return order.paymentStatus === 'Pending Verification' && orderStatusActions(order).includes('Cancelled');
}

export function canCustomerCancelOrder(order: OrderState): boolean {
  return order.orderStatus === 'Pending' && order.isActive !== false;
}

export function canDownloadInvoice(order: OrderState): boolean {
  return order.paymentStatus === 'Verified' &&
    ['Approved', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].includes(order.orderStatus);
}

import { describe, expect, it } from 'vitest';
import { initialDemo } from '../../../design-preview/fixtures';
import { display } from '../../../design-preview/context';
import {
  allowed,
  availability,
  batches,
  calculate,
  changeBlocked,
  conflict,
  currentNav,
  currentTime,
  deduct,
  elapsed,
  familyHistory,
  includesExpired,
  invoiceState,
  measurements,
  needsPurchase,
  nearExpiry,
  offset,
  samePrescription,
  sellable,
  stockLabel,
  summary,
  today,
  visitGroup,
} from '../../../design-preview/model';

describe('3B.UI.1.1 local workflows', () => {
  it('keeps physical stock separate from expired stock and an empty batch', () => {
    const { items } = initialDemo();
    expect(items[5].stock).toBe(21);
    expect(sellable(items[5])).toBe(0);
    expect(availability(items[5])).toBe('Unavailable · expired batch');
    expect(availability(items[7])).toBe('Out of stock');
    expect(needsPurchase(items[5])).toBe(true);
    expect(() => deduct(items[5], 1)).toThrow();
  });
  it('excludes expired and held lots while keeping usable units available', () => {
    const item = initialDemo().items[6];
    expect(includesExpired(item)).toBe(true);
    expect(nearExpiry(item)).toBe(true);
    expect(sellable(item)).toBe(95);
    expect(availability(item)).toBe('Available');
    const sold = deduct(item, 95);
    expect(sold.stock).toBe(15);
    expect(sellable(sold)).toBe(0);
    expect(stockLabel(sold)).toBe('Quarantined');
    expect(batches(sold).slice(1)).toEqual(batches(item).slice(1));
  });
  it('keeps a second eligible lot available when the first expires', () => {
    const item = {
      ...initialDemo().items[5],
      additionalBatches: [{ batch: 'TEST', quantity: 8, expiry: offset(2) }],
    };
    expect(sellable(item)).toBe(8);
    expect(sellable(deduct(item, 3))).toBe(5);
    expect(batches(deduct(item, 8))[0].quantity).toBe(13);
  });
  it('uses the same sellable amount for mixed pack checkout and stock availability', () => {
    const { items } = initialDemo();
    const bill = calculate([{ sku: items[6].sku, qty: 1, unit: 100 }], items, 0, 0);
    expect(bill.short).toBe(items[6]);
    expect(invoiceState(true, 0, bill.due, !!bill.short)).toBe('Review required');
  });
  it('distinguishes an empty, partial, paid and invalid draft', () => {
    expect(invoiceState(false, 0, 0, false)).toBe('Empty');
    expect(invoiceState(true, 40010, 35965, false)).toBe('Partial');
    expect(invoiceState(true, 0, 78500, false)).toBe('Unpaid');
    expect(invoiceState(true, 78500, 0, false)).toBe('Paid');
    expect(invoiceState(true, 78501, -1, true)).toBe('Review required');
  });
  it('anchors elapsed availability on the selected Dhaka day and time', () => {
    expect(elapsed(today, '10:00')).toBe(true);
    expect(elapsed(today, currentTime)).toBe(false);
    expect(elapsed(offset(-1), '16:30')).toBe(true);
    expect(elapsed(offset(1), '09:00')).toBe(false);
  });
  it('allows existing status updates but rejects new elapsed choices and occupied slots', () => {
    const d = initialDemo();
    const early = { ...d.appointments[0], time: '09:00' };
    expect(changeBlocked(undefined, early)).toBe(true);
    expect(changeBlocked(early, { ...early, status: 'Completed' })).toBe(false);
    expect(changeBlocked(d.appointments[1], early)).toBe(true);
    expect(conflict(d.appointments, { ...early, id: 'NEW', time: currentTime })).toBe(true);
  });
  it('reconciles the entire 23-invoice history including the seventh record', () => {
    const d = initialDemo();
    const history = familyHistory(d, 'CL-2401');
    expect(history.bills).toHaveLength(23);
    expect(history.open.map((b) => history.bills.indexOf(b))).toEqual([0, 6]);
    expect(history.balances.map((b) => b.amount)).toEqual([25000, 25000]);
    expect(history.total).toBe(50000);
    expect(history.total).toBe(
      summary(
        history.bills.map((b) => b.invoice),
        d.items,
      ).outstanding,
    );
    expect(familyHistory(d, 'unknown').total).toBe(0);
  });
  it('separates active, waiting and future appointments from history', () => {
    expect(
      ['In progress', 'Scheduled', 'Arrived', 'Completed', 'Cancelled', 'No-show'].map(visitGroup),
    ).toEqual([
      'Current consultation',
      'Upcoming appointments',
      'Waiting patients',
      'Completed visits',
      'Cancelled',
      'No-show',
    ]);
  });
  it('uses real sample visit weight and measurement date when present', () => {
    const d = initialDemo();
    const p = d.pets[0];
    const original = measurements(d, p);
    d.visits['AP-8301'] = {
      weight: '4.2',
      temperature: '',
      symptoms: '',
      diagnosis: '',
      notes: '',
      files: [],
      care: [],
    };
    expect(measurements(d, p)).toEqual([...original, { date: today, kg: 4.2 }]);
    expect(measurements(d, { ...p, id: 'unrelated' })).toEqual([]);
  });
  it('protects finalized snapshots from later edits and detects unchanged versions', () => {
    const rx = {
      sku: 'demo',
      dose: '',
      frequency: '',
      duration: '',
      instructions: 'Example',
      follow: '',
      template: 'Routine review',
    };
    expect(samePrescription(rx, { ...rx })).toBe(true);
    expect(samePrescription(rx, { ...rx, instructions: 'Amended sample' })).toBe(false);
    expect(samePrescription(rx, undefined)).toBe(false);
    expect(initialDemo().edits).toEqual({});
  });
  it('marks the destination once and keeps clinical and business views separate', () => {
    expect(currentNav('appointments', 'appointments')).toBe(true);
    expect(currentNav('appointments', 'appointments', true)).toBe(false);
    expect(allowed('doctor', 'billing')).toBe(false);
    expect(allowed('reception', 'manager')).toBe(false);
    expect(allowed('manager', 'prescriptions')).toBe(false);
  });
  it('preserves Bengali alert labels, stock reasons and exact partial-payment digits', () => {
    const bn = display('bn-BD');
    for (const key of [
      'Medical alert',
      'View invoice',
      'Elapsed',
      'Unavailable · expired batch',
      'Outstanding only',
      'Unsaved changes',
      'Adjustment reason',
    ])
      expect(bn.t(key)).toMatch(/[ঀ-৿]/);
    expect(bn.money(35965)).toBe('৳৩৫৯.৬৫');
    expect(display('en-BD').time(currentTime)).toBe('10:30');
  });
});

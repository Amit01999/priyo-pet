import { describe, expect, it } from 'vitest';
import { campaignBookingAvailable } from '../../../src/config/appointmentBooking';
import { formatDhakaDate, parseDeliveryCharge } from '../../../src/lib/commercialFormat';
import { queueImageBatch } from '../../../src/lib/orderedUploads';

describe('Phase 2C storefront and staff UI rules', () => {
  it('rejects an empty or invalid delivery fee and preserves decimal and zero values', () => {
    for (const value of ['', ' ', '-2', 'NaN', 'Infinity', '5e2']) expect(parseDeliveryCharge(value)).toBeUndefined();
    expect(parseDeliveryCharge('0')).toBe(0);
    expect(parseDeliveryCharge('82.5')).toBe(82.5);
  });

  it('honors the UI gate and backend registration window and formats dates in Dhaka', () => {
    const campaign = { registrationOpensAt: '2026-10-01T00:00:00+06:00', registrationClosesAt: '2026-10-02T00:00:00+06:00' };
    const inside = Date.parse('2026-09-30T22:00:00Z');
    expect(campaignBookingAvailable(campaign, true, inside)).toBe(true);
    expect(campaignBookingAvailable(campaign, false, inside)).toBe(false);
    expect(campaignBookingAvailable(campaign, true, Date.parse('2026-10-02T22:00:00Z'))).toBe(false);
    expect(formatDhakaDate('2026-09-30T22:00:00Z')).toBe('1 Oct 2026');
  });

  it('commits overlapping upload batches in selection order despite out-of-order responses and a failed upload', async () => {
    let done!: (value: string) => void;
    const delayed = new Promise<string>(resolve => { done = resolve; });
    let images = ['saved'];
    const append = (next: string[]) => { images = [...images, ...next]; };
    const earlier = queueImageBatch(Promise.resolve(), [delayed, Promise.resolve(undefined), Promise.resolve('second')], append);
    const later = queueImageBatch(earlier, [Promise.resolve('third')], append);
    images = ['current'];
    done('first');
    await later;
    expect(images).toEqual(['current', 'first', 'second', 'third']);
  });
});

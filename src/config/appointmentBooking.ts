// Rehearsal uses synthetic records. The release build mirrors the separately
// approved API switch. Server-side registration windows and slot rules still apply.
export const IS_APPOINTMENT_BOOKING_OPEN =
  (import.meta.env.DEV && import.meta.env.MODE === 'postgres-rehearsal') ||
  (import.meta.env.PROD && import.meta.env.MODE === 'postgres-release' &&
    import.meta.env.VITE_PRIYOPET_RELEASE_CAMPAIGN_BOOKING === '1');

export function campaignBookingAvailable(
  campaign: { registrationOpensAt: string; registrationClosesAt: string },
  enabled = IS_APPOINTMENT_BOOKING_OPEN,
  now = Date.now(),
): boolean {
  return enabled && now >= Date.parse(campaign.registrationOpensAt) && now <= Date.parse(campaign.registrationClosesAt);
}

export const BOOKING_CLOSED_TITLE =
  'Campaign appointment booking is currently closed.';

export const BOOKING_CLOSED_SUBTITLE =
  'Check the campaign information for registration dates.';

import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createCommerceFixture } from './commerceFixture.js';
import { campaignSchedule } from '../../src/db/postgres/campaign/schedule.js';
import { campaignAppointments } from '../../src/db/postgres/campaign/appointments.js';
import { campaignReads } from '../../src/db/postgres/campaign/reads.js';
import { defineCampaignTables } from '../../src/db/postgres/campaign/schema.js';
import { defineAssetTables } from '../../src/db/postgres/assets/schema.js';

export const day = '2027-01-05';
export const secondDay = '2027-01-06';
export const now = new Date('2027-01-01T00:00:00Z');
export const nonce = () => randomBytes(32).toString('base64url');
export const inputFor = (petName: string, slotNumber: number, date = day) => ({ guardianName: 'Fixture guardian', mobileNumber: '01700000000',
  email: 'appointment-fixture@example.test', petName, animalType: ['cat'], gender: 'male', age: 'y1_3', weight: '3kg',
  colorMarkings: 'White', previousVaccinationInfo: 'Synthetic history', currentHealthStatus: 'healthy', hearAboutCampaign: 'facebook',
  appointmentDate: date, slotNumber, consentAcknowledged: true, paymentReference: 'REF-' + randomBytes(7).toString('hex'), paymentConfirmedByUser: true });

export async function createCampaign5Fixture() {
  const base = await createCommerceFixture();
  const campaignNs = `${base.namespace}_cam`;
  const filesNs = `${base.namespace}_fs`;
  if (!/^priyopet_fixture_[a-f\d]{32}_shop_cam$/.test(campaignNs) || !/^priyopet_fixture_[a-f\d]{32}_shop_fs$/.test(filesNs))
    throw new Error('Unexpected campaign fixture namespace');
  async function cleanup() {
    try {
      await base.pool.query(`DROP SCHEMA IF EXISTS "${campaignNs}" CASCADE; DROP SCHEMA IF EXISTS "${filesNs}" CASCADE`);
    } finally { await base.dispose(); }
  }
  try {
    const migration = await readFile(new URL('../../drizzle-campaign/0000_campaign_assets.sql', import.meta.url), 'utf8')
      + '\n' + await readFile(new URL('../../drizzle-campaign/0001_asset_alias_suffix.sql', import.meta.url), 'utf8');
    await base.pool.query(migration.replaceAll('"priyopet_commerce"', `"${base.namespace}"`).replaceAll('"priyopet_sales"', `"${base.namespace}_sales"`)
      .replaceAll('"priyopet_identity"', `"${base.identity.schema}"`).replaceAll('"priyopet_campaign"', `"${campaignNs}"`)
      .replaceAll('"priyopet_files"', `"${filesNs}"`).replaceAll("'priyopet_files'", `'${filesNs}'`));
    const schedule = campaignSchedule(base.repo, { clock: () => now, merchant: '01700000000' });
    const appointments = campaignAppointments(base.repo, () => now);
    const reads = campaignReads(base.repo, () => now);
    const c = defineCampaignTables(campaignNs, base.identity.tables.accounts);
    const files = defineAssetTables(filesNs, base.identity.tables.accounts);
    async function campaign(slug: string, settings: Record<string, unknown> = {}) {
      return schedule.create(base.staff, { slug, title: 'Synthetic campaign', sponsor: 'Fixture sponsor', organizer: 'Fixture organizer',
        venue: 'Fixture clinic', venueMapQuery: 'Dhaka', dates: [day, secondDay], dailyStartTime: '09:00',
        slotDurationMinutes: 20, maxSlotsPerDay: 3, registrationOpensAt: new Date('2026-12-31T00:00:00Z'),
        registrationClosesAt: new Date('2027-01-09T00:00:00Z'), ...settings });
    }
    async function count() {
      return { bookings: await base.db.$count(c.bookings), claims: await base.db.$count(c.claims), slots: await base.db.$count(c.slots),
        decisions: await base.db.$count(c.decisions), history: await base.db.$count(c.history), intents: await base.db.$count(c.intents),
        requests: await base.db.$count(c.operations) };
    }
    return { ...base, c, files, campaignNs, filesNs, schedule, appointments, reads, campaign, count, cleanup };
  } catch (error) { await cleanup(); throw error; }
}

export type Campaign5Fixture = Awaited<ReturnType<typeof createCampaign5Fixture>>;
export function receipt(result: Awaited<ReturnType<Campaign5Fixture['appointments']['register']>>) {
  if (!('id' in result)) throw new Error('Expected a public receipt');
  return result;
}

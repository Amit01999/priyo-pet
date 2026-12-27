import { afterAll, beforeAll, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createCampaign5Fixture, day, secondDay, inputFor, type Campaign5Fixture } from './campaign5Fixture.js';
import { simple } from './commerceFixture.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { importCampaignFixture } from '../../src/db/postgres/campaign/legacy.js';
import { importAssetFixture } from '../../src/db/postgres/assets/legacy.js';
import { migrateIdentity } from '../../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../../src/db/postgres/sales/migrate.js';
import { migrateCampaign } from '../../src/db/postgres/campaign/migrate.js';

let f: Campaign5Fixture;
beforeAll(async () => { f = await createCampaign5Fixture(); });
afterAll(() => f?.cleanup());

it('applies foundation, identity, commerce, sales and campaign/asset migrations in order and replays the same journal', async () => {
  await migrate(f.db, { migrationsFolder: fileURLToPath(new URL('../../drizzle/', import.meta.url)) });
  await migrateIdentity(f.pool);
  await migrateCommerce(f.pool);
  await migrateSales(f.pool);
  await migrateCampaign(f.pool);
  const journal = 'select hash, created_at::text from priyopet_campaign_migrations.__drizzle_migrations';
  const first = await f.pool.query(journal);
  await migrateCampaign(f.pool);
  expect((await f.pool.query(journal)).rows).toEqual(first.rows);
  expect(first.rows).toHaveLength(2);
  expect(new Set(first.rows.map(({ hash }) => hash)).size).toBe(2);
  expect((await f.pool.query("select count(*)::int n from pg_tables where schemaname in ('priyopet_campaign','priyopet_files')")).rows[0].n).toBe(14);
  const role = await f.pool.query(`select rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls from pg_roles where rolname=current_user`);
  expect(Object.values(role.rows[0])).toEqual([false,false,false,false,false]);
  const grants = await f.pool.query(`select count(*)::int n from pg_class c join pg_namespace n on c.relnamespace=n.oid,
    lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    where n.nspname in ('priyopet_campaign','priyopet_files') and c.relkind='r' and a.grantee=0`);
  expect(grants.rows[0].n).toBe(0);
});

function sourceCampaign(slug: string, isActive = true) {
  return { _id: makePublicId(), slug, title: 'Synthetic source campaign', sponsor: 'Legacy sponsor', organizer: 'Legacy organizer',
    venue: 'Legacy venue', venueMapQuery: 'Khulna', dates: [day,secondDay], dailyStartTime: '09:00', slotDurationMinutes: 20,
    maxSlotsPerDay: 5, dayStatus: { [secondDay]: 'closed' }, dayCapacity: { [secondDay]: 3 }, isActive, fee: 78.15,
    registrationOpensAt: new Date('2026-12-31T00:00:00Z'), registrationClosesAt: new Date('2027-01-10T00:00:00Z') };
}

it('keeps original IDs, fee, ticket and decisions, and reports overlapping bookings, blocks, guards and missing links', async () => {
  const c = sourceCampaign('historical-campaign');
  const inactive = sourceCampaign('historical-inactive', false);
  const build = (pet: string, slot: number, state = 'Pending', date = day) => ({ ...inputFor(pet, slot, date),
    _id: makePublicId(), campaignId: c._id, appointmentTime: slot === 1 ? '09:00' : slot === 2 ? '09:20' : '10:00',
    bookingStatus: state, paymentStatus: state === 'Completed' ? 'Verified' : state === 'Cancelled' ? 'Rejected' : 'Pending Verification',
    paymentAmount: 78.15 });
  const complete = { ...build('মিনি',1,'Completed'), ticketReference: 'ORIGINAL-HISTORICAL-TICKET', appointmentNumber: 'APPOINTMENT-ORIGINAL',
    verifiedBy: f.staff.publicId, verifiedAt: new Date('2027-01-04T23:05:00Z'), statusHistory: [{ status: 'Pending' }, { status: 'Completed' }] };
  const pending = build('Friend pet',2);
  const rejected = build('Rejected pet',1,'Cancelled');
  const conflict = build('Conflicting block',4);
  const overlap = [build('Racing old one',3),build('Racing old two',3)];
  const invalid = build('Out of range',9);
  const missing = { ...build('Missing campaign',1), campaignId: makePublicId() };
  const goodBlock = { _id: makePublicId(), campaignId: c._id, date: secondDay, slotNumber: 2, reason: 'Legacy block', blockedByAdminId: f.staff.publicId };
  const badBlock = { ...goodBlock, _id: makePublicId(), date: day, slotNumber: 4 };
  const guards = [{ id: 'synthetic interrupted guard', campaignId: c._id, state: 'pending' }];
  const source = { campaigns: [c,inactive], blocks: [goodBlock,badBlock], appointments: [complete,pending,rejected,conflict,...overlap,invalid,missing], guards };
  const result = await importCampaignFixture(f.repo, source);
  expect(result.filter(({ state }) => state === 'imported')).toHaveLength(6);
  expect(result.filter(({ state }) => state === 'review')).toHaveLength(6);
  expect(await f.schedule.detail(c.slug)).toMatchObject({ paymentInfo: { amountBdt: 78.15 } });
  const ticket = await f.reads.ticket(f.staff, c.slug, complete._id);
  expect(ticket.appointment).toMatchObject({ _id: complete._id, ticketReference: complete.ticketReference, appointmentNumber: complete.appointmentNumber,
    paymentStatus: 'Verified', verifiedBy: f.staff.publicId, paymentAmount: 78.15, verifiedAt: complete.verifiedAt, createdAt: null });
  expect((await f.schedule.availability(c.slug, secondDay)).total).toBe(3);
  const summary = await f.reads.reconciliation(f.staff,c.slug);
  expect(summary.blocks).toBe(1);
  expect(summary.counts).toContainEqual(expect.objectContaining({ status: 'Completed', active: 1, totalMinor: '7815', verifiedMinor: '7815' }));
  expect(summary.exceptions).toContainEqual(expect.objectContaining({ reason: 'interrupted_legacy_guard' }));
  const counts = await f.count();
  expect(counts.intents).toBe(0);
  expect((await importCampaignFixture(f.repo, source)).filter(({ state }) => state === 'existing')).toHaveLength(6);
  expect(await f.count()).toEqual(counts);
});

it('preserves legacy provider records, shared associations, cleanup markers and unowned URLs on replay', async () => {
  const managed = 'https://res.cloudinary.com/fixture/image/upload/v1/priyopet/products/legacy-ok.png';
  const unknown = 'https://example.test/unmanaged-legacy.png';
  await f.catalogue.createProduct(f.staff, { ...simple, name: 'Converted image source', images: [managed,unknown] });
  await f.catalogue.createProduct(f.staff, { ...simple, name: 'Converted image shared', images: [managed] });
  const records = [
    { _id: 'priyopet/products/legacy-ok', url: managed, uploadedBy: f.staff.publicId },
    { _id: 'priyopet/products/legacy-pending', url: 'https://example.test/source-draft.png', uploadedBy: f.staff.publicId, state: 'Removing' },
    { _id: 'priyopet/products/legacy-fail', url: 'https://example.test/failed-draft.png', uploadedBy: f.staff.publicId, state: 'Cleanup failed' },
    { _id: 'priyopet/products/unknown-owner', url: 'https://example.test/source-unknown.png', uploadedBy: makePublicId() },
  ];
  const first = await importAssetFixture(f.repo, records);
  expect(first.results.map(({ status }) => status)).toEqual(['imported','imported','imported','review']);
  expect(first.reconciliation).toEqual({ productImages: 3, managed: 3, unmanaged: 1, shared: 1, unresolved: 1, pendingCleanup: 2 });
  expect((await importAssetFixture(f.repo, records)).reconciliation).toEqual(first.reconciliation);
  expect(await f.db.$count(f.files.assets)).toBe(4);
});

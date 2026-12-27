import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createSalesFixture, submission, type SalesFixture } from './salesFixture.js';
import { multiple, simple } from './commerceFixture.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { migrateIdentity } from '../../src/db/postgres/identity/migrate.js';
import { migrateCommerce } from '../../src/db/postgres/commerce/migrate.js';
import { migrateSales } from '../../src/db/postgres/sales/migrate.js';
import { importSalesFixture, reconcileSales } from '../../src/db/postgres/sales/legacy.js';

let f: SalesFixture;
beforeAll(async () => { f = await createSalesFixture(); });
afterAll(async () => f?.dispose());

it('replays generated migrations after foundation, identity and commerce without duplicate journal entries', async () => {
  await migrate(f.db, { migrationsFolder: fileURLToPath(new URL('../../drizzle/', import.meta.url)) });
  await migrateIdentity(f.pool);
  await migrateCommerce(f.pool);
  await migrateSales(f.pool);
  const journal = 'select hash, created_at::text from priyopet_sales_migrations.__drizzle_migrations';
  const first = await f.pool.query(journal);
  await migrateSales(f.pool);
  expect((await f.pool.query(journal)).rows).toEqual(first.rows);
  expect(first.rows).toHaveLength(1);
  expect((await f.pool.query("select count(*)::int n from pg_tables where schemaname = 'priyopet_sales'")).rows[0].n).toBe(9);
});

function mongoOrder(customerId: string, productId: string, variantId?: string, orderStatus = 'Pending', paymentStatus = 'Pending Verification') {
  const id = makePublicId();
  return { _id: id, orderNumber: `PP-20200220-${id.slice(-10).toUpperCase()}`, customerId, orderStatus, paymentStatus,
    shippingName: 'Synthetic historical customer', shippingAddress: 'Fixture lane', shippingPhone: '01700000000', shippingDistrict: 'Dhaka',
    paymentReference: `Legacy-${id}`, paymentMethod: 'bKash', paymentConfirmedByUser: true,
    subtotal: 25.35, total: 85.35, deliveryCharge: 60, isActive: orderStatus !== 'Cancelled',
    items: [{ productId, variantId, variantLabel: variantId ? 'Old name' : null, name: 'Historical item', image: 'https://img.example.test/legacy.png',
      quantity: 1, unitPriceRegular: 30.65, unitPriceDiscounted: 25.35, lineTotal: 25.35 }],
    statusHistory: [{ status: 'Pending', at: new Date('2020-02-20T08:15:30Z'), changedBy: 'customer' }],
  };
}

it('preserves paid cancellation, delivered, rejected and pending snapshots and applies no historical stock effect twice', async () => {
  const owner = await f.member();
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Legacy preserve' });
  await f.catalogue.archiveProduct(f.staff, product._id);
  const variant = product.variants.at(-1)!;
  const paid = { ...mongoOrder(owner.publicId, product._id, variant._id, 'Cancelled', 'Verified'),
    stockRestorationStatus: 'Completed', verifiedBy: f.staff.publicId, verifiedAt: new Date('2020-02-21T09:11:00Z'), paymentAmount: 85.35 };
  const delivered = mongoOrder(owner.publicId, product._id, variant._id, 'Delivered', 'Verified');
  const rejected = { ...mongoOrder(owner.publicId, product._id, variant._id, 'Cancelled', 'Rejected'), paymentRejectionReason: 'Evidence unavailable' };
  const pending = mongoOrder(owner.publicId, product._id, variant._id);
  const cancelled = mongoOrder(owner.publicId, product._id, variant._id, 'Cancelled');
  const orders = [paid, delivered, rejected, pending, cancelled];
  const movements = [...orders.map((row) => ({ _id: `${row._id}:Reserve:0`, productId: product._id, orderId: row._id, kind: 'Reserve', status: 'Applied' })),
    { _id: `${paid._id}:Restore:0`, productId: product._id, orderId: paid._id, kind: 'Restore', status: 'Pending' }];
  const fixture = { orders, movements, productReceipts: [{ productId: product._id, stockRestorationReceipts: [`${paid._id}:0`] }] };
  const before = await reconcileSales(f.repo, f.staff);
  const first = await importSalesFixture(f.repo, fixture);
  const after = await reconcileSales(f.repo, f.staff);
  expect(first.results.map(({ state }) => state)).toEqual(orders.map(() => 'imported'));
  expect(first.sourceTotals).toMatchObject({ orders: 5, items: 5, subtotal: 12675n, delivery: 30000n, total: 42675n,
    grossVerified: 17070n, rejected: 1, paidCancelled: 1 });
  expect(after).toMatchObject({ orders: before.orders + 5, items: before.items + 5, movements: before.movements + 6,
    grossVerified: (BigInt(before.grossVerified) + 17070n).toString(), paidCancelled: before.paidCancelled + 1, rejected: before.rejected + 1,
    balances: before.balances, mismatches: [] });
  expect(await f.reads.invoice(owner, paid._id)).toMatchObject({ order: { paymentStatus: 'Verified', orderStatus: 'Cancelled',
    verifiedBy: f.staff.publicId, verifiedAt: paid.verifiedAt, createdAt: null, items: [{ variantId: variant._id, variantLabel: 'Old name' }] } });
  expect((await importSalesFixture(f.repo, fixture)).results.map(({ state }) => state)).toEqual(orders.map(() => 'existing'));
  expect(await reconcileSales(f.repo, f.staff)).toEqual(after);
});

it('recovers only the proven outstanding line in a partial restoration and retains the completed receipt', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Receipt first line' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Receipt second line' });
  const initial = mongoOrder(owner.publicId, p._id, undefined, 'Cancelled', 'Rejected');
  const row = { ...initial, items: [initial.items[0], { ...initial.items[0], productId: q._id }],
    subtotal: 50.70, total: 110.70, stockRestorationStatus: 'Pending', stockRestorationIssue: 'Legacy write interrupted' };
  const markers = row.items.map((item, position) => ({ _id: `${row._id}:Reserve:${position}`, productId: item.productId,
    orderId: row._id, kind: 'Reserve', status: 'Applied' }));
  await importSalesFixture(f.repo, { orders: [row], movements: [...markers, { ...markers[0], _id: `${row._id}:Restore:0`, kind: 'Restore' }],
    productReceipts: [{ productId: p._id, stockRestorationReceipts: [`${row._id}:0`] }] });
  const before = await f.snapshot();
  expect(await f.workflow.status(f.staff, row._id, { orderStatus: 'Cancelled' })).toMatchObject({ stockRestorationStatus: 'Completed', paymentStatus: 'Rejected' });
  expect(await f.stock(p._id)).toBe(20);
  expect(await f.stock(q._id)).toBe(21);
  expect((await f.snapshot()).restorations - before.restorations).toBe(1);
  expect((await f.snapshot()).history).toBe(before.history);
  expect((await f.snapshot()).intents).toBe(before.intents);
});

it('quarantines conflicting references and ambiguous stock targets, and keeps drafts out of customer and dashboard data', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Legacy conflicts item' });
  const draft = { ...mongoOrder(owner.publicId, p._id), checkoutState: 'Reserving', checkoutKey: submission().checkoutKey };
  const first = mongoOrder(owner.publicId, p._id);
  const second = { ...mongoOrder(owner.publicId, p._id), paymentReference: first.paymentReference.toUpperCase() };
  const missing = { ...mongoOrder(owner.publicId, makePublicId(), makePublicId(), 'Cancelled', 'Rejected'), stockRestorationStatus: 'Pending' };
  const before = await f.reads.dashboard(f.staff);
  const result = await importSalesFixture(f.repo, { orders: [draft, first, second, missing] });
  expect(result.results.map(({ state }) => state)).toEqual(['held', 'review', 'review', 'imported']);
  expect((await f.reads.dashboard(f.staff)).totalOrders).toBe(before.totalOrders + 1);
  expect((await f.reads.myOrders(owner, {})).total).toBe(1);
  await expect(f.checkout.recover(owner, draft.checkoutKey)).rejects.toMatchObject({ errorCode: 'CHECKOUT_IN_PROGRESS' });
  await expect(f.workflow.status(f.staff, missing._id, { orderStatus: 'Cancelled' })).rejects.toMatchObject({ statusCode: 409 });
  expect(await f.stock(p._id)).toBe(20);
  const other = await f.member();
  await f.cart.add(other, { productId: p._id, quantity: 1 });
  await expect(f.checkout.submit(other, submission(draft.paymentReference))).rejects.toMatchObject({ errorCode: 'DUPLICATE_PAYMENT_REFERENCE' });
  expect((await f.workflow.recovery(f.staff)).attempts).toContainEqual({ id: draft._id, state: 'Held' });
});

it('paginates historical orders beyond fifty and enforces immutable snapshot and decision evidence', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Paging data' });
  const rows = Array.from({ length: 54 }, (_, index) => ({ ...mongoOrder(owner.publicId, p._id),
    createdAt: new Date(Date.UTC(2024, 0, 10, 1, index)), paymentReference: `Pagination-${index}` }));
  await importSalesFixture(f.repo, { orders: rows });
  const customer = await f.reads.myOrders(owner, { limit: 50, page: 2 });
  expect(customer).toMatchObject({ total: 54, totalPages: 2, page: 2 });
  expect(customer.data).toHaveLength(4);
  const staff = await f.reads.staffOrders(f.staff, { search: 'pagination-', from: '2024-01-10', to: '2024-01-10', page: 2, limit: 50 });
  expect(staff.data).toEqual(customer.data);
  const [stored] = await f.db.select().from(f.s.orders).where(eq(f.s.orders.publicId, rows[0]._id));
  await expect(f.db.update(f.s.orders).set({ subtotal: 0n }).where(eq(f.s.orders.id, stored.id))).rejects.toThrow();
  await expect(f.db.delete(f.s.lines).where(eq(f.s.lines.orderId, stored.id))).rejects.toThrow();
  await expect(f.db.update(f.s.claims).set({ status: 'Verified' }).where(eq(f.s.claims.orderId, stored.id))).rejects.toThrow();
});

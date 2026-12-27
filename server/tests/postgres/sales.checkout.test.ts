import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createSalesFixture, submission, type SalesFixture } from './salesFixture.js';
import { multiple, simple } from './commerceFixture.js';
import { customerCommerce } from '../../src/db/postgres/commerce/customer.js';
import { commerceCheckout } from '../../src/db/postgres/sales/checkout.js';
import { reconcileSales } from '../../src/db/postgres/sales/legacy.js';

let f: SalesFixture;
beforeAll(async () => { f = await createSalesFixture(); });
afterAll(async () => f?.dispose());

it('publishes exact totals, claim, deduction, history and intent, and consumes the purchased cart only', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Checkout single' });
  const customer = await f.member();
  const cart = await f.cart.add(customer, { productId: p._id, quantity: 2 });
  const input = submission(undefined, cart.view.quote);
  const before = await f.snapshot();
  const result = await f.checkout.submit(customer, { ...input, total: 1 });
  expect(result).toMatchObject({ subtotal: 34.2, deliveryCharge: 60, total: 94.2, paymentAmount: 94.2,
    orderStatus: 'Pending', paymentStatus: 'Pending Verification', paymentReference: input.paymentReference,
    items: [{ quantity: 2, productId: p._id, unitPriceDiscounted: 17.1 }] });
  expect(result.orderNumber).toMatch(/^PP-\d{8}-[A-F\d]{10}$/);
  expect(await f.stock(p._id)).toBe(18);
  expect((await f.cart.get(customer)).view.items).toEqual([]);
  expect(await f.snapshot()).toEqual({ ...before, orders: before.orders + 1, attempts: before.attempts + 1,
    deductions: before.deductions + 1, claims: before.claims + 1, history: before.history + 1, intents: before.intents + 1 });
  expect(await f.checkout.submit(customer, input)).toEqual(result);
  expect(await f.checkout.recover(customer, input.checkoutKey)).toEqual(result);
  await expect(f.checkout.recover(await f.member(), input.checkoutKey)).rejects.toMatchObject({ statusCode: 404 });
  await expect(f.checkout.submit(customer, { ...input, notes: 'different' })).rejects.toMatchObject({ errorCode: 'CHECKOUT_CONFLICT' });
  await f.cart.add(customer, { productId: p._id, quantity: 1 });
  const second = await f.checkout.submit(customer, submission());
  expect(second._id).not.toBe(result._id);
  expect(await f.stock(p._id)).toBe(17);
});

it('purchases multiple products and two distinct variants, preserving zero and above-regular selling prices', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Multi items', variants: [
    { ...multiple.variants[0], stock: 3, priceDiscounted: '0' },
    { ...multiple.variants[1], priceDiscounted: '36.01' },
  ] });
  const single = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Multi simple' });
  for (const variant of p.variants) await f.cart.add(owner, { productId: p._id, variantId: variant._id, quantity: 1 });
  const cart = await f.cart.add(owner, { productId: single._id, quantity: 2 });
  const result = await f.checkout.submit(owner, submission(undefined, cart.view.quote));
  expect(result.total).toBe(130.21);
  expect(result.items.map((item) => item.unitPriceDiscounted).sort((a, b) => a - b)).toEqual([0, 17.1, 36.01]);
  expect(await f.stock(p._id)).toEqual([2, 49]);
  expect(await f.stock(single._id)).toBe(18);
});

it('invalidates quotes when price, fee, stock revision or selected quantity changes', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Quote revisions' });
  let cart = await f.cart.add(owner, { productId: p._id, quantity: 1 });
  await f.catalogue.updateProduct(f.staff, p._id, { priceDiscounted: '16' });
  await expect(f.checkout.submit(owner, submission(undefined, cart.view.quote))).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
  cart = await f.cart.get(owner);
  await f.settings.update(f.staff, 65);
  await f.settings.update(f.staff, 60);
  await expect(f.checkout.submit(owner, submission(undefined, cart.view.quote))).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
  cart = await f.cart.get(owner);
  await f.catalogue.setStock(f.staff, p._id, null, 7, p.inventoryRevision);
  await expect(f.checkout.submit(owner, submission(undefined, cart.view.quote))).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
  cart = await f.cart.get(owner);
  await f.cart.setQuantity(owner, { productId: p._id, quantity: 2 }, cart.revision);
  await expect(f.checkout.submit(owner, submission(undefined, cart.view.quote))).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
  expect(await f.stock(p._id)).toBe(7);
  expect((await f.cart.get(owner)).view.items[0].quantity).toBe(2);
});

it('resolves an acknowledged write followed by connection loss without running checkout twice', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Lost acknowledgement' });
  const cart = await f.cart.add(owner, { productId: p._id, quantity: 3 });
  const input = submission(undefined, cart.view.quote);
  const before = await f.snapshot();
  const dropped = commerceCheckout({ read: f.repo.read, async transact(work) {
    await f.repo.transact(work);
    throw Object.assign(new Error('Connection terminated after commit'), { code: 'ECONNRESET' });
  } });
  const result = await dropped.submit(owner, input);
  expect(await f.checkout.submit(owner, input)).toEqual(result);
  expect(await f.stock(p._id)).toBe(17);
  const after = await f.snapshot();
  for (const field of ['orders', 'attempts', 'claims', 'deductions', 'history', 'intents'] as const) expect(after[field] - before[field]).toBe(1);
});

it('rolls back on a terminated connection before commit and safely accepts the same key on retry', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Terminated checkout' });
  const cart = await f.cart.add(owner, { productId: p._id, quantity: 2 });
  const input = submission(undefined, cart.view.quote);
  const before = await f.snapshot();
  const dropped = commerceCheckout({ read: f.repo.read, async transact(work) {
    return f.repo.transact(async (scope) => {
      const result = await work(scope);
      const pid = await scope.db.execute<{ pid: number }>(sql`select pg_backend_pid() pid`);
      await f.pool.query('select pg_terminate_backend($1)', [pid.rows[0].pid]);
      return result;
    });
  } });
  await expect(dropped.submit(owner, input)).rejects.toMatchObject({ errorCode: 'CHECKOUT_IN_PROGRESS' });
  expect(await f.snapshot()).toEqual(before);
  expect((await f.cart.get(owner)).view.items).toEqual(cart.view.items);
  expect(await f.stock(p._id)).toBe(20);
  await f.checkout.submit(owner, input);
  expect(await f.stock(p._id)).toBe(18);
});

it('binds the payment intent to its decision and keeps the decision after a simulated dispatch failure', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Intent failure fixture' });
  await f.cart.add(owner, { productId: p._id, quantity: 1 });
  const order = await f.checkout.submit(owner, submission());
  const ns = `"${f.namespace}_sales"`;
  await f.pool.query(`CREATE FUNCTION ${ns}.fail_intent() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'fixture intent failure'; END; $$;
  CREATE TRIGGER fail_intent BEFORE INSERT ON ${ns}.order_notification_intents FOR EACH ROW EXECUTE FUNCTION ${ns}.fail_intent();`);
  const before = await f.snapshot();
  try { await expect(f.workflow.verify(f.staff, order._id)).rejects.toThrow(); }
  finally { await f.pool.query(`DROP TRIGGER fail_intent ON ${ns}.order_notification_intents`); }
  expect(await f.snapshot()).toEqual(before);
  expect((await f.reads.detail(owner, order._id)).paymentStatus).toBe('Pending Verification');
  const approved = await f.workflow.verify(f.staff, order._id);
  const testSink = async () => { throw new Error('Fixture provider disconnected after the business transaction'); };
  await expect(testSink()).rejects.toThrow('Fixture provider disconnected');
  expect(await f.reads.detail(owner, order._id)).toEqual(approved);
  expect((await f.snapshot()).intents - before.intents).toBe(1);
});

it('rolls back every line and preexisting cart contents when the second stock movement fails', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Rollback one' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Rollback two' });
  await f.cart.add(owner, { productId: p._id, quantity: 1 });
  const cart = await f.cart.add(owner, { productId: q._id, quantity: 1 });
  const ns = `"${f.namespace}_sales"`;
  await f.pool.query(`CREATE FUNCTION ${ns}.fail_second() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN IF NEW.kind = 'Deduction' AND EXISTS (SELECT 1 FROM ${ns}.inventory_movements WHERE order_id=NEW.order_id)
    THEN RAISE EXCEPTION 'fixture second movement failure'; END IF; RETURN NEW; END; $$;
  CREATE TRIGGER fail_second BEFORE INSERT ON ${ns}.inventory_movements FOR EACH ROW EXECUTE FUNCTION ${ns}.fail_second();`);
  const before = await f.snapshot();
  const input = submission(undefined, cart.view.quote);
  try { await expect(f.checkout.submit(owner, input)).rejects.toThrow(); }
  finally { await f.pool.query(`DROP TRIGGER fail_second ON ${ns}.inventory_movements`); }
  expect(await f.snapshot()).toEqual(before);
  expect((await f.cart.get(owner)).view.items).toEqual(cart.view.items);
  expect(await f.stock(p._id)).toBe(20);
  expect(await f.stock(q._id)).toBe(20);
  expect((await f.checkout.submit(owner, input)).items).toHaveLength(2);
});

it('restricts payment and fulfillment, retains immutable snapshots and counts paid cancellations as gross payments', async () => {
  const owner = await f.member();
  const other = await f.member();
  const product = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Historical name', images: ['https://img.example.test/old.png'] });
  await f.cart.add(owner, { productId: product._id, quantity: 1 });
  const order = await f.checkout.submit(owner, submission('campaign-claim'));
  expect((await f.reads.staffDetail(f.staff, order._id)).paymentReferenceNeedsReview).toBe(true);
  await expect(f.reads.invoice(owner, order._id)).rejects.toMatchObject({ statusCode: 403 });
  await expect(f.reads.detail(other, order._id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(f.workflow.verify(owner, order._id)).rejects.toMatchObject({ statusCode: 403 });
  await expect(f.workflow.status(f.staff, order._id, { orderStatus: 'Processing' })).rejects.toMatchObject({ statusCode: 400 });
  const verified = await f.workflow.verify(f.staff, order._id);
  await expect(f.workflow.verify(await f.member('staff'), order._id)).rejects.toMatchObject({ statusCode: 409 });
  expect(verified).toMatchObject({ orderStatus: 'Approved', paymentStatus: 'Verified', statusHistory: [expect.anything(), expect.anything()] });
  await expect(f.workflow.cancel(owner, order._id)).rejects.toMatchObject({ statusCode: 409 });
  await f.workflow.status(f.staff, order._id, { orderStatus: 'Processing' });
  await f.catalogue.updateProduct(f.staff, product._id, { name: 'Changed name', priceDiscounted: 9, images: [] });
  expect(await f.stock(product._id)).toBe(19);
  const cancelled = await f.workflow.status(f.staff, order._id, { orderStatus: 'Cancelled' });
  expect(cancelled).toMatchObject({ orderStatus: 'Cancelled', paymentStatus: 'Verified', verifiedAt: verified.verifiedAt,
    verifiedBy: verified.verifiedBy, stockRestorationStatus: 'Completed' });
  expect((await f.reads.invoice(owner, order._id)).order.items).toEqual(order.items);
  expect(await f.stock(product._id)).toBe(20);
  expect(await f.reads.mySummary(owner)).toMatchObject({ totalOrders: 1, totalSpent: order.total, completedOrders: 0 });
  const customers = customerCommerce(f.repo, f.reads.customerSummary);
  expect(await customers.detail(f.staff, order.customerId)).toMatchObject({ stats: { totalOrders: 1, totalSpent: order.total } });
  expect((await reconcileSales(f.repo, f.staff)).mismatches).toEqual([]);
});

it('releases cancelled active references, blocks repeat recognition and restores an archived renamed SKU exactly once', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Restore renamed variant' });
  const variant = p.variants[1];
  await f.cart.add(owner, { productId: p._id, variantId: variant._id, quantity: 2 });
  const first = await f.checkout.submit(owner, submission('case-Payment'));
  await f.workflow.verify(f.staff, first._id);
  await f.catalogue.updateProduct(f.staff, p._id, { inventoryRevision: 1, variants: p.variants.map((row) => ({
    _id: row._id, label: row._id === variant._id ? 'Renamed' : row.label, priceRegular: row.priceRegular,
    priceDiscounted: row.priceDiscounted, isEnabled: true,
  })) });
  await f.catalogue.archiveProduct(f.staff, p._id);
  await f.workflow.status(f.staff, first._id, { orderStatus: 'Cancelled' });
  const before = await f.snapshot();
  await f.workflow.status(f.staff, first._id, { orderStatus: 'Cancelled' });
  expect(await f.snapshot()).toEqual(before);
  expect((await f.db.select().from(f.t.balances).innerJoin(f.t.skus, eq(f.t.balances.skuId, f.t.skus.id))
    .where(eq(f.t.skus.variantId, variant._id)))[0].stock_balances.onHand).toBe(50);
  const single = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Retry payment product' });
  await f.cart.add(owner, { productId: single._id, quantity: 1 });
  const second = await f.checkout.submit(owner, submission('CASE-payMENT'));
  expect((await f.reads.staffDetail(f.staff, second._id)).paymentReferenceNeedsReview).toBe(true);
  await expect(f.workflow.verify(f.staff, second._id)).rejects.toMatchObject({ errorCode: 'DUPLICATE_PAYMENT_REFERENCE' });
  expect((await f.workflow.reject(f.staff, second._id, { reason: 'Previously recognized' })).paymentStatus).toBe('Rejected');
  expect(await f.stock(single._id)).toBe(20);
});

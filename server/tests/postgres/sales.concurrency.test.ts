import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSalesFixture, submission, type SalesFixture } from './salesFixture.js';
import { multiple, simple } from './commerceFixture.js';

let f: SalesFixture;
beforeAll(async () => { f = await createSalesFixture(); });
afterAll(async () => f?.dispose());

async function queued<A, B>(resource: 'accounts' | 'products' | 'orders', key: string, first: () => Promise<A>, second: () => Promise<B>) {
  const namespace = resource === 'accounts' ? f.identity.schema : resource === 'products' ? f.namespace : `${f.namespace}_sales`;
  const qualified = `"${namespace}"."${resource}"`;
  const row = resource === 'accounts' ? 'id' : 'public_id';
  const blocker = await f.pool.connect();
  let a: Promise<A> | undefined;
  let b: Promise<B> | undefined;
  async function observe(count: number) {
    const limit = Date.now() + 1800;
    do {
      const { rows } = await f.pool.query<{ n: number }>(`select count(*)::int n from pg_stat_activity
        where datname=current_database() and query ilike $1 and cardinality(pg_blocking_pids(pid)) > 0`, [`%from ${qualified}%for update%`]);
      if (rows[0].n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    } while (Date.now() < limit);
    throw new Error(`Expected ${count} independent connections waiting on ${resource}`);
  }
  try {
    await blocker.query('BEGIN');
    await blocker.query(`SELECT 1 FROM ${qualified} WHERE ${row}=$1 FOR UPDATE`, [key]);
    a = first();
    void a.catch(() => undefined);
    await observe(1);
    b = second();
    void b.catch(() => undefined);
    await observe(2);
    await blocker.query('COMMIT');
    return await Promise.allSettled([a, b] as const);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await Promise.allSettled([a, b]);
  }
}

async function pending(name: string) {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name });
  await f.cart.add(owner, { productId: p._id, quantity: 1 });
  const order = await f.checkout.submit(owner, submission());
  return { owner, p, order };
}

it('deduplicates simultaneous submissions and preserves stock and a later cart addition', async () => {
  const owner = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Duplicate checkout queue' });
  const cart = await f.cart.add(owner, { productId: p._id, quantity: 1 });
  const input = submission(undefined, cart.view.quote);
  const before = await f.snapshot();
  const [a, b] = await queued('accounts', owner.id, () => f.checkout.submit(owner, input), () => f.checkout.submit(owner, input));
  expect(a.status).toBe('fulfilled');
  expect(b).toEqual(a);
  expect(await f.stock(p._id)).toBe(19);
  const after = await f.snapshot();
  for (const field of ['orders', 'attempts', 'claims', 'deductions', 'history', 'intents'] as const) expect(after[field] - before[field]).toBe(1);

  const next = await f.cart.add(owner, { productId: p._id, quantity: 2 });
  const submitted = submission(undefined, next.view.quote);
  const [bought, added] = await queued('accounts', owner.id, () => f.checkout.submit(owner, submitted),
    () => f.cart.add(owner, { productId: p._id, quantity: 1 }));
  expect([bought.status, added.status]).toEqual(['fulfilled', 'fulfilled']);
  expect((await f.cart.get(owner)).view.items[0].quantity).toBe(1);
  expect(await f.stock(p._id)).toBe(17);
});

it('prevents overselling across customer carts that contain the same last unit', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Last independently locked unit', stock: 1 });
  const first = await f.member();
  const second = await f.member();
  await f.cart.add(first, { productId: p._id, quantity: 1 });
  await f.cart.add(second, { productId: p._id, quantity: 1 });
  const before = await f.snapshot();
  const result = await queued('products', p._id, () => f.checkout.submit(first, submission()), () => f.checkout.submit(second, submission()));
  expect(result.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
  expect(result[1]).toMatchObject({ reason: { errorCode: 'OUT_OF_STOCK' } });
  expect(await f.stock(p._id)).toBe(0);
  expect((await f.cart.get(second)).view.items[0].quantity).toBe(1);
  expect((await f.snapshot()).deductions - before.deductions).toBe(1);
});

it('serializes overlapping multi-SKU purchases with different cart ordering and rejects a duplicate active reference', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Overlap p' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Overlap q' });
  const first = await f.member();
  const second = await f.member();
  for (const item of [p, q]) await f.cart.add(first, { productId: item._id, quantity: 2 });
  for (const item of [q, p]) await f.cart.add(second, { productId: item._id, quantity: 3 });
  const [a, b] = await queued('products', p._id, () => f.checkout.submit(first, submission('Overlap active')),
    () => f.checkout.submit(second, submission('overlap ACTIVE')));
  expect(a.status).toBe('fulfilled');
  expect(b).toMatchObject({ reason: { errorCode: 'DUPLICATE_PAYMENT_REFERENCE' } });
  expect((await f.cart.get(second)).view.items).toHaveLength(2);
  await f.checkout.submit(second, submission());
  expect(await f.stock(p._id)).toBe(15);
  expect(await f.stock(q._id)).toBe(15);
});

it.each(['adjustment', 'retirement'] as const)('rejects stale checkout after a concurrent %s', async (change) => {
  const p = await f.catalogue.createProduct(f.staff, { ...multiple, name: `Concurrent ${change}` });
  const owner = await f.member();
  const choice = p.variants[1];
  const cart = await f.cart.add(owner, { productId: p._id, variantId: choice._id, quantity: 1 });
  const result = await queued('products', p._id, async () => {
    if (change === 'adjustment') return f.catalogue.setStock(f.staff, p._id, choice._id, 40, p.inventoryRevision);
    return f.catalogue.updateProduct(f.staff, p._id, { inventoryRevision: p.inventoryRevision,
      variants: p.variants.slice(0, 1).map((row) => ({ ...row, isEnabled: true })) });
  }, () => f.checkout.submit(owner, submission(undefined, cart.view.quote)));
  expect(result.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
  expect(result[1]).toMatchObject({ reason: { errorCode: 'CHECKOUT_QUOTE_CHANGED' } });
  expect((await f.cart.get(owner)).view.items).toHaveLength(1);
});

it.each(['verify', 'reject'] as const)('keeps the original decision during a concurrent duplicate %s', async (action) => {
  const { order, p } = await pending(`Duplicate ${action}`);
  const second = await f.member('staff');
  const decision = (actor: typeof f.staff) => action === 'verify' ? f.workflow.verify(actor, order._id) : f.workflow.reject(actor, order._id, { reason: 'Original' });
  const before = await f.snapshot();
  const [a, b] = await queued('orders', order._id, () => decision(f.staff), () => decision(second));
  expect([a.status, b.status]).toEqual(['fulfilled', 'rejected']);
  const latest = await f.reads.detail(f.staff, order._id);
  if (a.status !== 'fulfilled') throw new Error('First payment decision did not succeed');
  expect(latest.verifiedAt).toEqual(a.value.verifiedAt);
  expect(latest.verifiedBy).toEqual(a.value.verifiedBy);
  const after = await f.snapshot();
  expect(after.decisions - before.decisions).toBe(1);
  expect(after.intents - before.intents).toBe(1);
  expect(after.history - before.history).toBe(1);
  expect(await f.stock(p._id)).toBe(action === 'reject' ? 20 : 19);
});

it.each(['verify', 'reject'] as const)('serializes verification versus rejection with %s first', async (first) => {
  const { order, p } = await pending(`Decision conflict ${first}`);
  const verify = () => f.workflow.verify(f.staff, order._id);
  const reject = () => f.workflow.reject(f.staff, order._id, { reason: 'Fixture' });
  const [a, b] = await queued('orders', order._id, first === 'verify' ? verify : reject, first === 'verify' ? reject : verify);
  expect([a.status, b.status]).toEqual(['fulfilled', 'rejected']);
  expect(await f.reads.detail(f.staff, order._id)).toMatchObject({ paymentStatus: first === 'verify' ? 'Verified' : 'Rejected' });
  expect(await f.stock(p._id)).toBe(first === 'verify' ? 19 : 20);
});

it.each(['verify', 'cancel'] as const)('serializes customer cancellation against verification with %s first', async (first) => {
  const { order, owner, p } = await pending(`Customer decision conflict ${first}`);
  const verify = () => f.workflow.verify(f.staff, order._id);
  const cancel = () => f.workflow.cancel(owner, order._id);
  const [a, b] = await queued('orders', order._id, first === 'verify' ? verify : cancel, first === 'verify' ? cancel : verify);
  expect([a.status, b.status]).toEqual(['fulfilled', 'rejected']);
  expect(await f.reads.detail(f.staff, order._id)).toMatchObject({ paymentStatus: first === 'verify' ? 'Verified' : 'Pending Verification' });
  expect(await f.stock(p._id)).toBe(first === 'verify' ? 19 : 20);
});

it.each(['staff', 'customer'] as const)('credits stock once when staff and customer cancel with %s first', async (first) => {
  const { order, p, owner } = await pending(`Cancellation ownership ${first}`);
  const staff = () => f.workflow.status(f.staff, order._id, { orderStatus: 'Cancelled' });
  const customer = () => f.workflow.cancel(owner, order._id);
  const before = await f.snapshot();
  const [a] = await queued('orders', order._id, first === 'staff' ? staff : customer, first === 'staff' ? customer : staff);
  expect(a.status).toBe('fulfilled');
  expect(await f.stock(p._id)).toBe(20);
  const after = await f.snapshot();
  expect(after.restorations - before.restorations).toBe(1);
  expect(after.history - before.history).toBe(1);
});

it.each(['reject', 'cancel'] as const)('preserves the winning decision when rejection and staff cancellation compete with %s first', async (first) => {
  const { order, p } = await pending(`Reject or cancel ${first}`);
  const reject = () => f.workflow.reject(f.staff, order._id, { reason: 'Fixture' });
  const cancel = () => f.workflow.status(f.staff, order._id, { orderStatus: 'Cancelled' });
  const before = await f.snapshot();
  const [a] = await queued('orders', order._id, first === 'reject' ? reject : cancel, first === 'reject' ? cancel : reject);
  expect(a.status).toBe('fulfilled');
  expect(await f.stock(p._id)).toBe(20);
  const after = await f.snapshot();
  expect(after.restorations - before.restorations).toBe(1);
  expect(after.history - before.history).toBe(1);
  expect(after.decisions - before.decisions).toBe(Number(first === 'reject'));
});

it('serializes cancellation with an explicit stock edit and journals both effects without conflating revisions', async () => {
  const { order, p } = await pending('Edit and cancel');
  const [adjust, cancel] = await queued('products', p._id, () => f.catalogue.setStock(f.staff, p._id, null, 7, 1),
    () => f.workflow.status(f.staff, order._id, { orderStatus: 'Cancelled' }));
  expect([adjust.status, cancel.status]).toEqual(['fulfilled', 'fulfilled']);
  expect(await f.stock(p._id)).toBe(8);
  expect((await f.catalogue.detailAdmin(f.staff, p._id)).inventoryRevision).toBe(3);
});

it('keeps claim, business state and stock intact if a multi-line rejection fails after the first credit', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Reject rollback p' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Reject rollback q' });
  const owner = await f.member();
  await f.cart.add(owner, { productId: p._id, quantity: 2 });
  await f.cart.add(owner, { productId: q._id, quantity: 1 });
  const order = await f.checkout.submit(owner, submission());
  const ns = `"${f.namespace}_sales"`;
  await f.pool.query(`CREATE FUNCTION ${ns}.fail_credit() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN IF NEW.kind = 'Restoration' AND EXISTS (SELECT 1 FROM ${ns}.inventory_movements WHERE order_id=NEW.order_id AND kind='Restoration')
    THEN RAISE EXCEPTION 'fixture second credit failure'; END IF; RETURN NEW; END; $$;
  CREATE TRIGGER fail_credit BEFORE INSERT ON ${ns}.inventory_movements FOR EACH ROW EXECUTE FUNCTION ${ns}.fail_credit();`);
  const before = await f.snapshot();
  try { await expect(f.workflow.reject(f.staff, order._id, {})).rejects.toThrow(); }
  finally { await f.pool.query(`DROP TRIGGER fail_credit ON ${ns}.inventory_movements`); }
  expect(await f.snapshot()).toEqual(before);
  expect(await f.stock(p._id)).toBe(18);
  expect(await f.stock(q._id)).toBe(19);
  expect(await f.reads.detail(owner, order._id)).toMatchObject({ paymentStatus: 'Pending Verification', orderStatus: 'Pending' });
  expect(await f.workflow.reject(f.staff, order._id, {})).toMatchObject({ paymentStatus: 'Rejected', orderStatus: 'Cancelled' });
});

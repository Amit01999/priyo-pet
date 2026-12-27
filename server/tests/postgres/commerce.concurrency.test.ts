import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createCommerceFixture, multiple, simple, type CommerceFixture } from './commerceFixture.js';

let f: CommerceFixture;
beforeAll(async () => {
  f = await createCommerceFixture();
});
afterAll(async () => f?.dispose());

async function whileBlocked<T, U>(
  blockerSql: string,
  blockerParams: string[],
  waiterPattern: string,
  first: () => Promise<T>,
  second: () => Promise<U>,
) {
  const blocker = await f.pool.connect();
  let a: Promise<T> | undefined;
  let b: Promise<U> | undefined;
  async function waitForBlocked(count: number) {
    const deadline = Date.now() + 1900;
    do {
      const { rows } = await f.pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND query LIKE $1 AND cardinality(pg_blocking_pids(pid)) > 0',
        [waiterPattern],
      );
      if (rows[0].n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    } while (Date.now() < deadline);
    throw new Error('Did not observe expected independent PostgreSQL lock waiter');
  }
  try {
    await blocker.query('BEGIN');
    await blocker.query(blockerSql, blockerParams);
    a = first();
    void a.catch(() => undefined);
    await waitForBlocked(1);
    b = second();
    void b.catch(() => undefined);
    await waitForBlocked(2);
    await blocker.query('COMMIT');
    return await Promise.allSettled([a, b] as const);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await Promise.allSettled([a, b]);
  }
}

function whileLocked<T, U>(
  table: 'accounts' | 'products',
  column: 'id' | 'public_id',
  key: string,
  first: () => Promise<T>,
  second: () => Promise<U>,
) {
  const namespace = table === 'accounts' ? f.identity.schema : f.namespace;
  const qualified = `"${namespace}"."${table}"`;
  return whileBlocked(
    `SELECT 1 FROM ${qualified} WHERE "${column}"=$1 FOR UPDATE`,
    [key],
    `%from ${qualified}%for update%`,
    first,
    second,
  );
}

function whileWritesBlocked<T, U>(
  table: 'categories' | 'shop_settings',
  operation: 'insert into' | 'update',
  first: () => Promise<T>,
  second: () => Promise<U>,
) {
  const qualified = `"${f.namespace}"."${table}"`;
  return whileBlocked(`LOCK TABLE ${qualified} IN SHARE MODE`, [], `%${operation} ${qualified}%`, first, second);
}

it('serializes concurrent disjoint profile edits without losing either value', async () => {
  const a = await f.member();
  const results = await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.customer.updateProfile(a, { address: 'First lane' }),
    () => f.customer.updateProfile(a, { district: 'Second district' }),
  );
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  expect(await f.customer.getProfile(a)).toMatchObject({
    address: 'First lane',
    district: 'Second district',
  });
});

it('rejects one duplicate create and one racing slug change without rewriting other category data', async () => {
  const created = await whileWritesBlocked(
    'categories',
    'insert into',
    () => f.catalogue.createCategory(f.staff, { name: 'Slug competition' }),
    () => f.catalogue.createCategory(f.staff, { name: 'Slug competition' }),
  );
  expect(created.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(created).toContainEqual(expect.objectContaining({ reason: expect.objectContaining({ statusCode: 409 }) }));
  const a = await f.catalogue.createCategory(f.staff, { name: 'Category x' });
  const b = await f.catalogue.createCategory(f.staff, { name: 'Category y' });
  const changed = await whileWritesBlocked(
    'categories',
    'update',
    () => f.catalogue.updateCategory(f.staff, a._id, { slug: 'same-target' }),
    () => f.catalogue.updateCategory(f.staff, b._id, { slug: 'same-target' }),
  );
  expect(changed.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(changed).toContainEqual(expect.objectContaining({ reason: expect.objectContaining({ statusCode: 409 }) }));
  expect(await f.db.$count(f.t.categories, eq(f.t.categories.slug, 'same-target'))).toBe(1);
  expect(await f.db.$count(f.t.categories)).toBe(3);
});

it('initializes one singleton when both first reads attempt to insert it', async () => {
  const initialized = await whileWritesBlocked('shop_settings', 'insert into', f.settings.read, f.settings.read);
  const settings = await f.settings.read();
  expect(initialized).toEqual([
    { status: 'fulfilled', value: settings },
    { status: 'fulfilled', value: settings },
  ]);
  expect(settings).toMatchObject({ deliveryChargeBdt: 60, revision: 0 });
  expect(await f.db.$count(f.t.settings)).toBe(1);
});

it('preserves a stock change when a stale catalogue form writes metadata concurrently', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Stock lock order' });
  const results = await whileLocked(
    'products',
    'public_id',
    product._id,
    () => f.catalogue.setStock(f.staff, product._id, null, 5, product.inventoryRevision),
    () =>
      f.catalogue.updateProduct(f.staff, product._id, {
        description: 'Updated without stock intent',
        stock: 20,
        catalogRevision: product.catalogRevision,
      }),
  );
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  expect(await f.catalogue.detailAdmin(f.staff, product._id)).toMatchObject({
    stock: 5,
    catalogRevision: 1,
    inventoryRevision: 1,
    description: 'Updated without stock intent',
  });
});

it('rejects a concurrent stale catalogue revision and rolls back a duplicate variant update', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Version lock order' });
  const results = await whileLocked(
    'products',
    'public_id',
    product._id,
    () =>
      f.catalogue.updateProduct(f.staff, product._id, { description: 'First version', catalogRevision: 0 }),
    () =>
      f.catalogue.updateProduct(f.staff, product._id, { description: 'Stale version', catalogRevision: 0 }),
  );
  expect(results[0].status).toBe('fulfilled');
  expect(results[1].status).toBe('rejected');
  const edited = await f.catalogue.detailAdmin(f.staff, product._id);
  const change = {
    _id: edited.variants[1]._id,
    label: 'Temporary',
    priceRegular: 36,
    priceDiscounted: 24,
    stock: 11,
  };
  await expect(
    f.catalogue.updateProduct(f.staff, product._id, {
      catalogRevision: 1,
      inventoryRevision: 0,
      variants: [change, change],
    }),
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(await f.catalogue.detailAdmin(f.staff, product._id)).toEqual(edited);
});

it('resolves a renamed variant under the common product lock and rejects a loser after retirement', async () => {
  const a = await f.member();
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Variant locks' });
  const large = product.variants[1];
  const input = { productId: product._id, variantId: large._id, quantity: 2 };
  const renamed = await whileLocked(
    'products',
    'public_id',
    product._id,
    () =>
      f.catalogue.updateProduct(f.staff, product._id, {
        inventoryRevision: 0,
        variants: [{ _id: large._id, label: 'New label', priceRegular: 35, priceDiscounted: 25.35 }],
      }),
    () => f.cart.add(a, input),
  );
  expect(renamed.every((result) => result.status === 'fulfilled')).toBe(true);
  expect((await f.cart.get(a)).view.items[0]).toMatchObject({ variantLabel: 'New label', quantity: 2 });
  const retired = await whileLocked(
    'products',
    'public_id',
    product._id,
    () =>
      f.catalogue.updateProduct(f.staff, product._id, {
        inventoryRevision: 1,
        variants: [{ label: 'Other', priceRegular: 17, priceDiscounted: 15, stock: 6 }],
      }),
    () => f.cart.add(a, input),
  );
  expect(retired[0].status).toBe('fulfilled');
  expect(retired[1].status).toBe('rejected');
  expect((await f.cart.get(a)).view.items[0]).toMatchObject({ isAvailable: false, quantity: 2 });
});

it('creates one cart and sums concurrent additions to the same SKU', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Concurrent cart signup' });
  const a = await f.member();
  const results = await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.cart.add(a, { productId: product._id, quantity: 2 }),
    () => f.cart.add(a, { productId: product._id, quantity: 3 }),
  );
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  expect(await f.db.$count(f.t.carts, eq(f.t.carts.accountId, a.id))).toBe(1);
  const cart = await f.cart.get(a);
  expect(cart.revision).toBe(2);
  expect(cart.view.items).toHaveLength(1);
  expect(cart.view.items[0].quantity).toBe(5);
});

it('keeps concurrently added variants distinct and rejects a stale quantity change', async () => {
  const a = await f.member();
  const p = await f.catalogue.createProduct(f.staff, {
    ...multiple,
    name: 'Variants added together',
    variants: multiple.variants.map((v) => ({ ...v, stock: 10 })),
  });
  const [first, second] = p.variants.map((v) => ({ productId: p._id, variantId: v._id, quantity: 1 }));
  await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.cart.add(a, first),
    () => f.cart.add(a, second),
  );
  const original = await f.cart.get(a);
  expect(original.view.items).toHaveLength(2);
  const updates = await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.cart.setQuantity(a, { ...first, quantity: 2 }, original.revision),
    () => f.cart.setQuantity(a, { ...second, quantity: 3 }, original.revision),
  );
  expect(updates.map((update) => update.status)).toEqual(['fulfilled', 'rejected']);
  const current = await f.cart.get(a);
  expect(current.revision).toBe(3);
  expect(current.view.items.map((item) => item.quantity).sort()).toEqual([1, 2]);
});

it('does not recreate a line when a remove beats a queued quantity update', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Remove before editing' });
  const a = await f.member();
  const selection = { productId: p._id, quantity: 1 };
  const first = await f.cart.add(a, selection);
  const results = await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.cart.remove(a, selection),
    () => f.cart.setQuantity(a, { ...selection, quantity: 9 }, first.revision),
  );
  expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
  const current = await f.cart.get(a);
  expect(current.view.items).toHaveLength(0);
  expect(current.revision).toBe(2);
});

it('preserves concurrent additions as checkout consumes only the purchased part', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Consume under lock' });
  const a = await f.member();
  const selection = { productId: p._id, quantity: 2 };
  const first = await f.cart.add(a, selection);
  const purchase = [{ lineId: first.view.items[0].lineId, quantity: 2 }];
  const results = await whileLocked(
    'accounts',
    'id',
    a.id,
    () => f.cart.add(a, { ...selection, quantity: 3 }),
    () => f.cart.withCheckoutCart(a, async ({ consume }) => consume(purchase)),
  );
  expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  const current = await f.cart.get(a);
  expect(current.revision).toBe(3);
  expect(current.view.items[0].quantity).toBe(3);
});

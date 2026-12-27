import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createCommerceFixture, multiple, simple, type CommerceFixture } from './commerceFixture.js';

let f: CommerceFixture;
beforeAll(async () => {
  f = await createCommerceFixture();
});
afterAll(async () => f?.dispose());

it('totals exact current prices, preserves per-SKU ownership, and leaves physical stock intact', async () => {
  const owner = await f.member();
  const other = await f.member();
  const product = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Exact cart terms' });
  const before = await f.cart.get(owner);
  expect(before).toMatchObject({ revision: 0, view: { items: [], deliveryCharge: 0, total: 0 } });
  const added = await f.cart.add(owner, { productId: product._id, quantity: 3 });
  expect(added).toMatchObject({
    revision: 1,
    subtotalMinor: 5130n,
    itemCount: 3n,
    view: { subtotal: 51.3, total: 111.3 },
  });
  expect((await f.cart.get(other)).view.items).toHaveLength(0);
  await f.catalogue.updateProduct(f.staff, product._id, { priceDiscounted: '1.05' });
  const repriced = await f.cart.get(owner);
  expect(repriced.subtotalMinor).toBe(315n);
  expect(repriced.view.quote).not.toBe(added.view.quote);
  expect(repriced.revision).toBe(added.revision);
  const [balance] = await f.db
    .select()
    .from(f.t.balances)
    .where(eq(f.t.balances.skuId, added.targets[0].skuId));
  expect(balance.onHand).toBe(20);
  expect((await f.cart.clear(owner, 1)).view.items).toHaveLength(0);
});

it('handles disabled, archived, foreign and retired targets without dropping existing selections', async () => {
  const owner = await f.member();
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Retirement cart' });
  const other = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Wrong parent cart' });
  await expect(f.cart.add(owner, { productId: product._id, quantity: 1 })).rejects.toMatchObject({
    errorCode: 'VALIDATION_ERROR',
  });
  await expect(
    f.cart.add(owner, { productId: product._id, variantId: other.variants[1]._id, quantity: 1 }),
  ).rejects.toMatchObject({ statusCode: 404 });
  await expect(
    f.cart.add(owner, { productId: product._id, variantId: product.variants[0]._id, quantity: 1 }),
  ).rejects.toMatchObject({ errorCode: 'OUT_OF_STOCK' });
  const variant = product.variants[1];
  const base = await f.cart.add(owner, { productId: product._id, variantId: variant._id, quantity: 1 });
  await f.catalogue.updateProduct(f.staff, product._id, {
    variants: [{ _id: variant._id, label: 'Large renamed', priceRegular: 35, priceDiscounted: 25.35 }],
    inventoryRevision: product.inventoryRevision,
  });
  const renamed = await f.cart.get(owner);
  expect(renamed.view.items[0]).toMatchObject({
    variantLabel: 'Large renamed',
    lineId: base.view.items[0].lineId,
  });
  await f.catalogue.updateProduct(f.staff, product._id, {
    variants: [
      {
        label: 'Replacement',
        priceRegular: 12,
        priceDiscounted: 12,
        stock: 4,
      },
    ],
    inventoryRevision: renamed.targets[0].inventoryRevision,
  });
  await expect(
    f.cart.add(owner, { productId: product._id, variantId: variant._id, quantity: 1 }),
  ).rejects.toMatchObject({ statusCode: 404 });
  expect((await f.cart.get(owner)).view.items[0]).toMatchObject({
    variantId: variant._id,
    isAvailable: false,
    availableStock: 0,
  });
  await f.catalogue.archiveProduct(f.staff, product._id);
  expect((await f.cart.get(owner)).view.items[0]).toMatchObject({ productSlug: '', isAvailable: false });
});

it('keeps revisions on no-op edits and distinguishes an overstock quantity from a purchase', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Cart quantity edits' });
  const a = await f.member();
  const input = { productId: p._id, quantity: 1 };
  const added = await f.cart.add(a, input);
  await expect(f.cart.setQuantity(a, { ...input, quantity: 1.25 })).rejects.toMatchObject({
    name: 'ZodError',
  });
  expect((await f.cart.setQuantity(a, input)).revision).toBe(added.revision);
  const excessive = await f.cart.setQuantity(a, { ...input, quantity: 22 }, added.revision);
  expect(excessive.view.items[0]).toMatchObject({ quantity: 22, isAvailable: false, availableStock: 20 });
  expect(excessive.view.items[0].lineId).not.toBe(added.view.items[0].lineId);
  await expect(f.cart.remove(a, input, added.revision)).rejects.toMatchObject({ statusCode: 409 });
  expect((await f.cart.remove(a, input, excessive.revision)).view.items).toHaveLength(0);
});

it('invalidates live quotes after a fee change including changes away and back', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Fee validation' });
  const a = await f.member();
  const original = await f.cart.add(a, { productId: p._id, quantity: 1 });
  await f.settings.update(f.staff, '0');
  const zero = await f.cart.get(a);
  expect(zero.view.deliveryCharge).toBe(0);
  expect(zero.view.quote).not.toBe(original.view.quote);
  await f.settings.update(f.staff, original.view.deliveryCharge);
  const restored = await f.cart.get(a);
  expect(restored.view.quote).not.toBe(original.view.quote);
  expect(restored.view.total).toBe(original.view.total);
});

it('consumes purchased quantities once, keeps later additions and leaves unrelated lines alone', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Purchase selection' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Unrelated selection' });
  const a = await f.member();
  const first = await f.cart.add(a, { productId: p._id, quantity: 2 });
  const lines = [{ lineId: first.view.items[0].lineId, quantity: 2 }];
  await f.cart.add(a, { productId: p._id, quantity: 3 });
  await f.cart.add(a, { productId: q._id, quantity: 4 });
  const revision = await f.cart.withCheckoutCart(a, async ({ consume }) => consume(lines));
  expect(await f.cart.withCheckoutCart(a, async ({ consume }) => consume(lines))).toBe(revision);
  const final = await f.cart.get(a);
  expect(final.view.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ quantity: 3, productId: p._id }),
      expect.objectContaining({ quantity: 4, productId: q._id }),
    ]),
  );
  expect(final.view.items.find((item) => item.productId === p._id)?.lineId).not.toBe(lines[0].lineId);
  expect(final.targets.find((item) => item.skuId === first.targets[0].skuId)?.quantity).toBe(3);
});

it('leaves an edited quantity and a remove/re-add untouched when a stale checkout recovers', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Edited after checkout' });
  const a = await f.member();
  const first = await f.cart.add(a, { productId: p._id, quantity: 2 });
  const purchased = [{ lineId: first.view.items[0].lineId, quantity: 2 }];
  await f.cart.setQuantity(a, { productId: p._id, quantity: 6 });
  await f.cart.withCheckoutCart(a, async ({ consume }) => consume(purchased));
  expect((await f.cart.get(a)).view.items[0].quantity).toBe(6);
  await f.cart.remove(a, { productId: p._id });
  const newLine = await f.cart.add(a, { productId: p._id, quantity: 7 });
  expect(await f.cart.withCheckoutCart(a, async ({ consume }) => consume(purchased))).toBe(newLine.revision);
  expect((await f.cart.get(a)).view.items[0].quantity).toBe(7);
});

it('rolls back cart consumption and simulated dependent writes when checkout preparation fails', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Rolled back cart' });
  const a = await f.member();
  const first = await f.cart.add(a, { productId: p._id, quantity: 2 });
  await expect(
    f.cart.withCheckoutCart(a, async ({ tx, snapshot, consume }) => {
      expect(snapshot.view.quote).toBe(first.view.quote);
      await consume([{ lineId: first.view.items[0].lineId, quantity: 2 }]);
      await tx.db
        .update(tx.t.balances)
        .set({ onHand: 18 })
        .where(eq(tx.t.balances.skuId, snapshot.targets[0].skuId));
      throw new Error('Controlled rollback');
    }),
  ).rejects.toThrow('Controlled rollback');
  expect((await f.cart.get(a)).view).toEqual(first.view);
  const [balance] = await f.db
    .select()
    .from(f.t.balances)
    .where(eq(f.t.balances.skuId, first.targets[0].skuId));
  expect(balance.onHand).toBe(20);
});

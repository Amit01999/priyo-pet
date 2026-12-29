import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createCommerceFixture, multiple, simple, type CommerceFixture } from './commerceFixture.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { bdt, poisha } from '../../src/db/postgres/commerce/repository.js';
import { customerCommerce } from '../../src/db/postgres/commerce/customer.js';

let f: CommerceFixture;
beforeAll(async () => {
  f = await createCommerceFixture();
});
afterAll(async () => f?.dispose());

it('uses the identity account as the sole profile and shipping authority', async () => {
  await f.customer.updateProfile(f.owner, {
    name: 'নতুন নাম',
    address: 'Sample lane',
    district: 'Dhaka',
    phone: '+8801712345678',
  });
  const view = await f.customer.getProfile(f.owner);
  expect(view).toMatchObject({
    id: f.owner.publicId,
    name: 'নতুন নাম',
    district: 'Dhaka',
    phone: '01712345678',
  });
  const row = await f.identity.repository.read.findAccount(f.owner);
  expect(row).toMatchObject({ address: 'Sample lane', district: 'Dhaka', phone: '01712345678' });
  const another = await f.member();
  await f.customer.updateProfile(another, { phone: '01712345678' });
  const matches = await f.customer.list(f.staff, { page: 1, limit: 20, search: '01712345678' });
  expect(matches.total).toBe(2);
  await expect(f.customer.getProfile({ ...f.staff, realm: 'customer' })).rejects.toMatchObject({
    statusCode: 401,
  });
  await expect(f.customer.list(f.owner, { page: 1, limit: 20 })).rejects.toMatchObject({ statusCode: 403 });
});

it('paginates staff directory past 50 and requires a separate verified order projection', async () => {
  const a = f.identity.tables.accounts;
  await f.db.insert(a).values(
    Array.from({ length: 54 }, (_, i) => ({
      publicId: makePublicId(),
      realm: 'customer' as const,
      name: 'Directory customer ' + i,
      email: makePublicId() + '@example.test',
      active: i > 0,
    })),
  );
  const page = await f.customer.list(f.staff, { page: 2, limit: 50, search: 'Directory customer' });
  expect(page).toMatchObject({ page: 2, limit: 50, total: 54, totalPages: 2 });
  expect(page.data).toHaveLength(4);
  expect(
    (await f.customer.list(f.staff, { page: 1, limit: 50, search: 'Directory customer', active: false }))
      .total,
  ).toBe(1);
  expect(await f.customer.detail(f.staff, f.owner.publicId)).toMatchObject({ orderSummary: 'unavailable' });
  const summary = customerCommerce(f.repo, async (owner, page) => {
    expect(owner.accountId).toBe(f.owner.accountId);
    return {
      stats: { totalOrders: 1, pendingOrders: 0, completedOrders: 1, totalSpent: 400 },
      recentOrders: [{ orderNumber: 'Synthetic invoice' }],
      orderPage: page,
      orderPages: 2,
    };
  });
  expect(await summary.detail(f.staff, f.owner.publicId, 2)).toMatchObject({
    stats: { totalSpent: 400 },
    orderPage: 2,
  });
});

it('retains an archived category link and lets a new category reuse the former slug', async () => {
  const category = await f.catalogue.createCategory(f.staff, { name: 'Pet Shelf' });
  const product = await f.catalogue.createProduct(f.staff, {
    ...simple,
    categoryId: category._id,
    name: 'Shelf Cat Food',
  });
  await f.catalogue.updateCategory(f.staff, category._id, { isActive: false });
  expect((await f.catalogue.list({ page: 1, limit: 20, categorySlug: category.slug })).total).toBe(0);
  expect(await f.catalogue.categories(f.staff)).toEqual(
    expect.arrayContaining([expect.objectContaining({ _id: category._id })]),
  );
  await f.catalogue.archiveCategory(f.staff, category._id);
  const replacement = await f.catalogue.createCategory(f.staff, { name: 'Pet Shelf' });
  expect(replacement._id).not.toBe(category._id);
  expect((await f.catalogue.detailAdmin(f.staff, product._id)).categoryId).toBe(category._id);
  await expect(f.catalogue.detail(product.slug)).rejects.toMatchObject({ statusCode: 404 });
  expect(
    (await f.db.select().from(f.t.categories).where(eq(f.t.categories.publicId, category._id)))[0],
  ).toMatchObject({ name: category.name, slug: category.slug, active: false });
});

it('preserves each SKU through rename, retirement and product archival', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'Variants lifecycle' });
  const [small, large] = product.variants;
  const updated = await f.catalogue.updateProduct(f.staff, product._id, {
    variants: [{ _id: large._id, label: 'Large renamed', priceRegular: 35, priceDiscounted: 25.35 }],
    catalogRevision: product.catalogRevision,
    inventoryRevision: product.inventoryRevision,
  });
  expect(updated.variants).toHaveLength(1);
  expect(updated.variants[0]).toMatchObject({ _id: large._id, label: 'Large renamed', stock: 50 });
  const stored = await f.db.select().from(f.t.skus).where(eq(f.t.skus.variantId, small._id));
  expect(stored[0]).toMatchObject({ retired: true, enabled: false });
  expect(
    (await f.db.select().from(f.t.skus).where(eq(f.t.skus.variantId, large._id)))[0].previousLabels,
  ).toContain('Large');
  await f.catalogue.archiveProduct(f.staff, product._id);
  await expect(f.catalogue.detailAdmin(f.staff, product._id)).rejects.toMatchObject({ statusCode: 404 });
  expect((await f.db.select().from(f.t.skus).where(eq(f.t.skus.variantId, large._id))).length).toBe(1);
});

it('limits variant photos to the current gallery and updates storefront and cart without changing stock', async () => {
  const cover = 'https://example.test/cover.png';
  const detail = 'https://example.test/detail.png';
  const product = await f.catalogue.createProduct(f.staff, {
    ...multiple, name: 'Variant gallery', images: [cover, detail],
    variants: multiple.variants.map((variant, index) => ({ ...variant, imageUrl: index === 1 ? detail : null })),
  });
  const large = product.variants[1];
  expect(large.imageUrl).toBe(detail);
  expect((await f.catalogue.detail(product.slug)).product.variants[1].imageUrl).toBe(detail);
  const shopper = await f.member();
  const cart = await f.cart.add(shopper, { productId: product._id, variantId: large._id, quantity: 1 });
  expect(cart.view.items[0].image).toBe(detail);
  const attempted = product.variants.map(variant => ({ ...variant, imageUrl: 'https://example.test/unrelated.png' }));
  await expect(f.catalogue.updateProduct(f.staff, product._id, { variants: attempted }))
    .rejects.toMatchObject({ statusCode: 409 });
  await expect(f.catalogue.updateProduct(f.staff, product._id, {
    catalogRevision: product.catalogRevision, inventoryRevision: product.inventoryRevision, variants: attempted,
  })).rejects.toMatchObject({ statusCode: 400 });
  const saved = await f.catalogue.updateProduct(f.staff, product._id, {
    images: [cover], catalogRevision: product.catalogRevision,
  });
  expect(saved.variants[1]).toMatchObject({ _id: large._id, stock: large.stock });
  expect(saved.inventoryRevision).toBe(product.inventoryRevision);
  expect(saved.variants[1].imageUrl).toBeUndefined();
  await f.catalogue.updateProduct(f.staff, product._id, { images: [cover, detail], catalogRevision: saved.catalogRevision });
  expect((await f.catalogue.detail(product.slug)).product.variants[1].imageUrl).toBeUndefined();
  expect((await f.cart.get(shopper)).view.items[0].image).toBe(cover);
});

it('uses a stable base SKU and checks catalogue and inventory revisions independently', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Single source' });
  const adjusted = await f.catalogue.setStock(f.staff, product._id, null, 15, product.inventoryRevision);
  const edited = await f.catalogue.updateProduct(f.staff, product._id, {
    name: 'Single source new',
    stock: 20,
    catalogRevision: product.catalogRevision,
  });
  expect(edited).toMatchObject({ stock: 15, inventoryRevision: adjusted.inventoryRevision });
  await expect(
    f.catalogue.updateProduct(f.staff, product._id, { name: 'Stale', catalogRevision: 0 }),
  ).rejects.toMatchObject({ statusCode: 409 });
  await expect(f.catalogue.setStock(f.staff, product._id, null, 0, 0)).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(
    (await f.db.select().from(f.t.balances).where(eq(f.t.balances.skuId, adjusted.skuId)))[0].onHand,
  ).toBe(15);
});

it('validates exact money and retains zero and non-discount display semantics', async () => {
  expect(poisha(0.1) + poisha('0.20')).toBe(30n);
  expect(bdt(poisha('70368744177663.99')).toFixed(2)).toBe('70368744177663.99');
  for (const bad of ['-1', '1.001', ' 60 ', '1e2', '70368744177664', Number.NaN])
    expect(() => poisha(bad)).toThrow();
  const product = await f.catalogue.createProduct(f.staff, {
    ...simple,
    name: 'Special fixture zero',
    priceDiscounted: 0,
  });
  expect(product.priceDiscounted).toBe(0);
  const next = await f.catalogue.updateProduct(f.staff, product._id, {
    priceRegular: 0,
    priceDiscounted: '8.05',
  });
  expect(next).toMatchObject({ priceRegular: 0, priceDiscounted: 8.05 });
  await expect(f.catalogue.createProduct(f.staff, { name: 'Missing price' })).rejects.toMatchObject({
    statusCode: 400,
  });
});

it('preserves ordered image references including an archived product and never infers provider ownership', async () => {
  const a = 'https://res.cloudinary.com/example/image/upload/v1/synthetic-a.png';
  const b = 'https://images.example.test/synthetic-b.png';
  const product = await f.catalogue.createProduct(f.staff, {
    ...simple,
    name: 'Ordered image fixture',
    images: [a, b],
  });
  const updated = await f.catalogue.updateProduct(f.staff, product._id, { images: [b, a] });
  expect(updated.images).toEqual([b, a]);
  expect(updated.imagePublicIds).toEqual([]);
  await f.catalogue.archiveProduct(f.staff, product._id);
  const [stored] = await f.db.select().from(f.t.products).where(eq(f.t.products.publicId, product._id));
  const active = await f.db.select().from(f.t.images).where(eq(f.t.images.productId, stored.id));
  expect(active.filter((row) => !row.detachedAt).map((row) => row.url)).toEqual([b, a]);
  expect(active.filter((row) => row.detachedAt)).toHaveLength(2);
});

it('matches price and stock on the same eligible variant and treats search punctuation literally', async () => {
  const product = await f.catalogue.createProduct(f.staff, { ...multiple, name: 'নীল [Pet] বাটি unique' });
  const search = 'নীল [pet] unique';
  expect(
    (await f.catalogue.list({ page: 1, limit: 20, search, maxPrice: 15, inStockOnly: true })).total,
  ).toBe(0);
  expect(
    (await f.catalogue.list({ page: 1, limit: 20, search, maxPrice: 15, inStockOnly: false })).data[0]
      .variants[0]._id,
  ).toBe(product.variants[0]._id);
  expect(
    (await f.catalogue.list({ page: 1, limit: 20, search, minPrice: 25, inStockOnly: true })).data[0]
      .variants[0]._id,
  ).toBe(product.variants[1]._id);
  expect((await f.catalogue.list({ page: 1, limit: 20, search: '%' })).total).toBe(0);
});

it('returns accurate staff pages beyond the first 50 products', async () => {
  await f.db.insert(f.t.products).values(
    Array.from({ length: 57 }, (_, i) => ({
      publicId: makePublicId(),
      name: 'Paging demo ' + i,
      slug: 'page-demo-' + i,
      hasVariants: false,
    })),
  );
  const result = await f.catalogue.listAdmin(f.staff, {
    page: 2,
    limit: 50,
    search: 'Paging demo',
    sort: 'name',
  });
  expect(result).toMatchObject({ total: 57, totalPages: 2, page: 2 });
  expect(result.data).toHaveLength(7);
});

it('enforces one settings row, valid fees, authorization and stale revision rejection', async () => {
  const snapshots = await Promise.all([f.settings.read(), f.settings.read(), f.settings.read()]);
  expect(snapshots[0].deliveryChargeBdt).toBe(60);
  expect(new Set(snapshots.map((view) => view._id)).size).toBe(1);
  expect(await f.db.$count(f.t.settings)).toBe(1);
  await expect(f.settings.update(f.owner, '4')).rejects.toMatchObject({ statusCode: 403 });
  await expect(f.settings.update(f.staff, '2.999')).rejects.toMatchObject({ statusCode: 400 });
  expect(await f.settings.update(f.staff, '0', 0)).toMatchObject({ deliveryChargeBdt: 0, revision: 1 });
  await expect(f.settings.update(f.staff, '6', 0)).rejects.toMatchObject({ statusCode: 409 });
  expect(await f.settings.read()).toMatchObject({ deliveryChargeBdt: 0, revision: 1 });
});

it('blocks cart ownership by a staff account and a forged product/SKU pair at the database', async () => {
  const holder = await f.member();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Owned item' });
  const q = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Another item' });
  await expect(
    f.db.insert(f.t.carts).values({ publicId: makePublicId(), accountId: f.staff.id }),
  ).rejects.toMatchObject({ cause: { code: '23503' } });
  const cart = await f.cart.get(holder);
  const [sku] = await f.db
    .select({ id: f.t.skus.id })
    .from(f.t.skus)
    .innerJoin(f.t.products, and(eq(f.t.products.id, f.t.skus.productId), eq(f.t.products.publicId, q._id)));
  const [product] = await f.db.select().from(f.t.products).where(eq(f.t.products.publicId, p._id));
  await expect(
    f.db
      .insert(f.t.cartLines)
      .values({
        cartId: cart.cartId,
        skuId: sku.id,
        productId: product.id,
        lineId: makePublicId(),
        quantity: 1,
      }),
  ).rejects.toMatchObject({ cause: { code: '23503' } });
});

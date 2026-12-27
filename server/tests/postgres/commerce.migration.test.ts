import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createCommerceFixture, type CommerceFixture } from './commerceFixture.js';
import { importCommerceFixture } from '../../src/db/postgres/commerce/legacy.js';
import { migrateCommerce } from '../../src/db/postgres/commerce/migrate.js';
import { migrateIdentity } from '../../src/db/postgres/identity/migrate.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { requireSession } from './identityFixture.js';

let f: CommerceFixture;
beforeAll(async () => {
  f = await createCommerceFixture();
});
afterAll(async () => f?.dispose());

it('replays each isolated namespace migration in dependency order with one commerce journal entry', async () => {
  await migrate(f.db, { migrationsFolder: fileURLToPath(new URL('../../drizzle/', import.meta.url)) });
  await migrateIdentity(f.pool);
  await migrateCommerce(f.pool);
  const statement = 'SELECT hash, created_at::text FROM priyopet_commerce_migrations.__drizzle_migrations';
  const first = await f.pool.query(statement);
  await migrateCommerce(f.pool);
  expect((await f.pool.query(statement)).rows).toEqual(first.rows);
  expect(first.rows).toHaveLength(1);
  const result = await f.pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'priyopet_commerce'",
  );
  expect(result.rows[0].n).toBe(8);
});

it('imports legacy profile, archived category, stable variants, ordered images, exact stock, fees and cart without duplicate relations', async () => {
  const now = new Date('2024-04-06T05:06:07Z');
  const email = 'legacy-member@example.test';
  const customer = makePublicId();
  const archived = makePublicId();
  const current = makePublicId();
  const base = makePublicId();
  const product = makePublicId();
  const retained = makePublicId();
  const retired = makePublicId();
  const cart = makePublicId();
  const delivery = makePublicId();
  const managedUrl = 'https://res.cloudinary.com/example/image/upload/v1/mapped.png';
  const legacyUrl = 'https://res.cloudinary.com/example/image/upload/v1/unconfirmed.png';
  const fixtures = {
    customers: [
      {
        _id: customer,
        name: 'শেয়ার পরিবার',
        email,
        passwordHash: f.hash,
        isActive: true,
        phone: '01700000011',
        address: 'Sample lane',
        district: 'Dhaka',
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: makePublicId(),
        name: 'Family relation',
        email: 'relative@example.test',
        passwordHash: f.hash,
        isActive: false,
        phone: '01700000011',
      },
    ],
    categories: [
      { _id: archived, name: 'Early pets', slug: 'early-pets', isActive: false, archivedAt: now },
      { _id: current, name: 'Other pets', slug: 'other-pets', createdAt: now, updatedAt: now },
    ],
    products: [
      {
        _id: base,
        name: 'Legacy simple',
        slug: 'legacy-simple',
        categoryId: archived,
        priceRegular: '18.29',
        priceDiscounted: '0',
        stock: 17,
        isEnabled: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: product,
        name: 'Legacy mixed',
        slug: 'legacy-mixed',
        categoryId: current,
        hasVariants: true,
        images: [managedUrl, legacyUrl],
        imageAssets: [{ url: managedUrl, publicId: 'fixtures/mapped' }],
        imagePublicIds: ['fixtures/unmatched'],
        inventoryRevision: 4,
        catalogRevision: 2,
        variants: [
          {
            _id: retained,
            label: 'Size 7',
            previousLabels: ['Large'],
            priceRegular: 15,
            priceDiscounted: 14.5,
            stock: 10,
          },
          {
            _id: retired,
            label: 'Old variant',
            priceRegular: 10,
            priceDiscounted: 8,
            stock: 1,
            isRetired: true,
            isEnabled: false,
          },
        ],
      },
    ],
    productImageAssets: [{ _id: 'fixtures/mapped', url: managedUrl }],
    carts: [
      {
        _id: cart,
        customerId: customer,
        revision: 12,
        createdAt: now,
        updatedAt: now,
        items: [
          { productId: product, variantId: retained, quantity: 2, lineId: makePublicId() },
          { productId: product, variantId: retired, quantity: 1 },
        ],
      },
    ],
    settings: [{ _id: delivery, deliveryChargeBdt: '72.10', updatedAt: now }],
  };
  const first = await importCommerceFixture(f.repo, f.identity.repository, fixtures);
  expect(first.filter((row) => row.status === 'review')).toEqual([]);
  const repeated = await importCommerceFixture(f.repo, f.identity.repository, fixtures);
  expect(repeated.every((row) => row.status === 'existing')).toBe(true);
  expect(first.some((row) => row.notes.includes('image_ownership_unconfirmed_at_position_1'))).toBe(true);
  expect(first.some((row) => row.notes.includes('generated_stable_line_id'))).toBe(true);
  const connection = requireSession(await f.identity.auth.login('customer', email, f.password));
  expect(connection.user.id).toBe(customer);
  const profile = await f.identity.repository.read.findAccount({ publicId: customer, realm: 'customer' });
  expect(profile).toMatchObject({ address: 'Sample lane', district: 'Dhaka', createdAt: now });
  const mixed = await f.catalogue.detailAdmin(f.staff, product);
  expect(mixed).toMatchObject({
    _id: product,
    categoryId: current,
    inventoryRevision: 4,
    catalogRevision: 2,
  });
  expect(mixed.images).toEqual([managedUrl, legacyUrl]);
  expect(mixed.imagePublicIds).toEqual(['fixtures/mapped']);
  expect(mixed.variants).toEqual([
    expect.objectContaining({ _id: retained, stock: 10, priceDiscounted: 14.5 }),
  ]);
  expect(await f.catalogue.detailAdmin(f.staff, base)).toMatchObject({
    _id: base,
    categoryId: archived,
    isEnabled: false,
    priceDiscounted: 0,
    createdAt: now,
  });
  const target = await f.cart.get({ realm: 'customer', accountId: profile!.id });
  expect(target.revision).toBe(12);
  expect(target.view).toMatchObject({ subtotal: 29, deliveryCharge: 72.1, total: 101.1 });
  expect(target.view.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ variantId: retired, isAvailable: false })]),
  );
  const [saved] = await f.db.select().from(f.t.carts).where(eq(f.t.carts.publicId, cart));
  expect(saved.legacyId).toBe(cart);
  expect((await f.settings.read())._id).toBe(delivery);
  expect((await f.db.select().from(f.t.skus).where(eq(f.t.skus.variantId, retired)))[0]).toMatchObject({
    legacyVariantId: retired,
    retired: true,
    retiredAt: null,
  });
});

it('reports conflicting slugs, missing SKU references and pending stock without partial conversion', async () => {
  const p = await f.catalogue.createProduct(f.staff, {
    name: 'Existing fixture',
    priceRegular: 5,
    priceDiscounted: 5,
    stock: 8,
  });
  const duplicate = makePublicId();
  const pending = makePublicId();
  const ambiguous = makePublicId();
  const bad = makePublicId();
  const sameEmail = [makePublicId(), makePublicId()];
  const report = await importCommerceFixture(f.repo, f.identity.repository, {
    customers: sameEmail.map((id) => ({
      _id: id,
      name: 'Conflicting fixture',
      email: 'DUPLICATE@example.test',
      passwordHash: f.hash,
      isActive: true,
    })),
    products: [
      { _id: duplicate, slug: p.slug, name: 'Conflicting legacy name', priceRegular: 5, priceDiscounted: 5 },
      {
        _id: pending,
        slug: 'pending-fixture',
        name: 'Pending',
        priceRegular: 2,
        priceDiscounted: 2,
        inventoryOperation: 'pending-fixture',
      },
      {
        _id: ambiguous,
        slug: 'ambiguous-fixture',
        name: 'Ambiguous',
        hasVariants: true,
        variants: Array.from({ length: 2 }, () => ({
          _id: duplicate,
          label: 'Same',
          priceRegular: 1,
          priceDiscounted: 1,
        })),
      },
    ],
    carts: [
      {
        _id: bad,
        customerId: f.owner.publicId,
        items: [
          { productId: p._id, quantity: 1 },
          { productId: p._id, variantId: makePublicId(), quantity: 2 },
        ],
      },
    ],
    settings: [
      { _id: makePublicId(), deliveryChargeBdt: 10 },
      { _id: makePublicId(), deliveryChargeBdt: 11 },
    ],
  });
  expect(report.map((row) => [row.source, row.status, row.notes[0]])).toEqual([
    ['customer', 'review', 'duplicate_source_customer_identity'],
    ['customer', 'review', 'duplicate_source_customer_identity'],
    ['product', 'review', 'conflicting_relationship_or_identity'],
    ['product', 'review', 'pending_inventory_operation'],
    ['product', 'review', 'duplicate_variant_ids'],
    ['shop_settings', 'review', 'multiple_legacy_singletons'],
    ['cart', 'review', 'missing_or_repeated_cart_sku'],
  ]);
  expect(await f.db.$count(f.t.carts, eq(f.t.carts.publicId, bad))).toBe(0);
  for (const publicId of sameEmail) {
    expect(await f.identity.repository.read.findAccount({ realm: 'customer', publicId })).toBeUndefined();
  }
  expect(
    await f.db.$count(
      f.t.products,
      and(eq(f.t.products.publicId, p._id), eq(f.t.products.name, 'Existing fixture')),
    ),
  ).toBe(1);
});

import { and, eq, isNull, sql } from 'drizzle-orm';
import { z, ZodError } from 'zod';
import { AppError } from '../../../errors/AppError.js';
import { hashToken } from '../../../utils/tokens.js';
import { postgresErrorCode } from '../errors.js';
import { importLegacyIdentity } from '../identity/legacy.js';
import type { IdentityRepository } from '../identity/repository.js';
import { poisha, publicId, type CommerceRepository, type Scope } from './repository.js';
import { recordOpening } from '../sales/stock.js';

const id = z.string().transform(publicId);
const date = z.date().nullish();
const dates = z.object({ createdAt: date, updatedAt: date });
const quantity = z.number().int().safe().nonnegative();
const money = z.union([z.string(), z.number()]).transform(poisha);
const categorySchema = dates.extend({
  _id: id,
  name: z.string().min(1),
  slug: z.string().min(1),
  isActive: z.boolean().optional(),
  archivedAt: date,
});
const productSchema = categorySchema.omit({ isActive: true }).extend({
  categoryId: id.nullish(),
  description: z.string().nullish(),
  brand: z.string().nullish(),
  featured: z.boolean().optional(),
  attributes: z.record(z.string(),z.string()).optional(),
  hasVariants: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  priceRegular: money.nullish(),
  priceDiscounted: money.nullish(),
  stock: quantity.nullish(),
  catalogRevision: quantity.nullish(),
  inventoryRevision: quantity.nullish(),
  inventoryOperation: z.string().nullish(),
  stockRestorationReceipts: z.array(z.string()).optional(),
  images: z.array(z.string().min(1)).default([]),
  imagePublicIds: z.array(z.string()).optional(),
  imageAssets: z.array(z.object({ url: z.string(), publicId: z.string().nullish() })).optional(),
  variants: z
    .array(
      dates.extend({
        _id: id,
        label: z.string().min(1),
        priceRegular: money,
        priceDiscounted: money,
        stock: quantity.nullish(),
        isRetired: z.boolean().optional(),
        retiredAt: date,
        isEnabled: z.boolean().optional(),
        previousLabels: z.array(z.string()).optional(),
        attributes: z.record(z.string(),z.string()).optional(),
      }),
    )
    .default([]),
});
const cartSchema = dates.extend({
  _id: id,
  customerId: id,
  revision: quantity.nullish(),
  items: z.array(
    z.object({
      productId: id,
      variantId: id.nullish(),
      quantity: quantity.min(1),
      lineId: z.string().min(1).max(128).nullish(),
    }),
  ),
});
const settingsSchema = dates.extend({ _id: id, deliveryChargeBdt: money });
const registrySchema = z.array(
  z.object({
    _id: z.string().min(1),
    url: z.string().min(1),
    state: z.enum(['Available', 'Removing', 'Removed']).optional(),
    deletedAt: date,
  }),
);

const stamp = (row: z.infer<typeof dates>) => ({
  createdAt: row.createdAt ?? null,
  updatedAt: row.updatedAt ?? null,
});
class Review extends Error {}
function unresolved(reason: string): never {
  throw new Review(reason);
}

type Entry = {
  source: string;
  id: string | null;
  status: 'imported' | 'existing' | 'review';
  notes: string[];
};
type LegacyFixture = {
  customers?: Record<string, unknown>[];
  categories?: unknown[];
  products?: unknown[];
  carts?: unknown[];
  settings?: unknown[];
  productImageAssets?: unknown[];
};

function sourceId(value: unknown) {
  if (typeof value !== 'object' || !value || !('_id' in value)) return null;
  const raw = value._id;
  return typeof raw === 'string' && /^[a-f\d]{24}$/i.test(raw) ? raw.toLowerCase() : null;
}

function classify(error: unknown) {
  if (error instanceof Review) return error.message;
  if (error instanceof ZodError || error instanceof AppError) return 'invalid_source_values';
  const cause = (error as { cause?: unknown } | null)?.cause ?? error;
  if (['23505', '23503', '23514'].includes(postgresErrorCode(cause) ?? ''))
    return 'conflicting_relationship_or_identity';
  throw error;
}

export async function importCommerceFixture(
  repository: CommerceRepository,
  identities: IdentityRepository,
  source: LegacyFixture,
) {
  const report: Entry[] = [];
  const held = new Set<string>();
  const customerIds = new Map<string, number>();
  const customerEmails = new Map<string, number>();
  const normalizedEmail = (row: Record<string, unknown>) =>
    typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
  for (const row of source.customers ?? []) {
    const key = sourceId(row);
    const email = normalizedEmail(row);
    if (key) customerIds.set(key, (customerIds.get(key) ?? 0) + 1);
    if (email) customerEmails.set(email, (customerEmails.get(email) ?? 0) + 1);
  }
  for (const row of source.customers ?? []) {
    const key = sourceId(row);
    if ((key && customerIds.get(key)! > 1) || (customerEmails.get(normalizedEmail(row)) ?? 0) > 1) {
      if (key) held.add('customer:' + key);
      report.push({
        source: 'customer',
        id: key,
        status: 'review',
        notes: ['duplicate_source_customer_identity'],
      });
      continue;
    }
    const result = await importLegacyIdentity(identities, { ...row, source: 'customers' });
    const notes =
      result.status === 'review'
        ? [result.reason]
        : !row.createdAt || !row.updatedAt
          ? ['identity_timestamp_not_in_source']
          : [];
    if (result.status === 'review' && key) held.add('customer:' + key);
    report.push({ source: 'customer', id: key, status: result.status, notes });
  }

  async function collect<T extends z.infer<typeof dates> & { _id: string }>(
    kind: string,
    rows: unknown[],
    parse: (input: unknown) => T,
    work: (tx: Scope, row: T, notes: string[]) => Promise<'imported' | 'existing'>,
  ) {
    const duplicates = new Map<string, number>();
    for (const raw of rows) {
      const key = sourceId(raw);
      if (key) duplicates.set(key, (duplicates.get(key) ?? 0) + 1);
    }
    for (const raw of rows) {
      const key = sourceId(raw);
      const notes: string[] = [];
      try {
        if (key && (duplicates.get(key) ?? 0) > 1) unresolved('repeated_source_id');
        const row = parse(raw);
        if (!row.createdAt || !row.updatedAt) notes.push('missing_source_timestamp');
        const status = await repository.transact(async (tx) => {
          await tx.db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${tx.t.schema.schemaName}), 30903)`);
          return work(tx, row, notes);
        });
        report.push({ source: kind, id: row._id, status, notes });
      } catch (error) {
        if (key) held.add(kind + ':' + key);
        report.push({ source: kind, id: key, status: 'review', notes: [classify(error)] });
      }
    }
  }

  await collect('category', source.categories ?? [], categorySchema.parse, async ({ db, t }, row) => {
    const [existing] = await db.select().from(t.categories).where(eq(t.categories.publicId, row._id));
    if (existing) {
      if (existing.legacyId !== row._id || existing.slug !== row.slug || existing.name !== row.name)
        unresolved('category_id_conflict');
      return 'existing';
    }
    await db
      .insert(t.categories)
      .values({
        publicId: row._id,
        legacyId: row._id,
        name: row.name,
        slug: row.slug,
        active: !row.archivedAt && row.isActive !== false,
        archivedAt: row.archivedAt,
        ...stamp(row),
      });
    return 'imported';
  });

  const registry = registrySchema.safeParse(source.productImageAssets ?? []);
  const imageRegistry = new Map<string, Set<string>>();
  if (registry.success)
    for (const record of registry.data) {
      if (record.deletedAt || (record.state && record.state !== 'Available')) continue;
      const urls = imageRegistry.get(record._id) ?? new Set<string>();
      urls.add(record.url);
      imageRegistry.set(record._id, urls);
    }
  if (!registry.success)
    report.push({ source: 'image_registry', id: null, status: 'review', notes: ['invalid_registry'] });

  await collect('product', source.products ?? [], productSchema.parse, async (tx, row, notes) => {
    const { db, t } = tx;
    if (row.inventoryOperation) unresolved('pending_inventory_operation');
    if (row.stockRestorationReceipts?.length) notes.push('restore_receipts_require_phase_3b4_review');
    const [category] = row.categoryId
      ? await db.select().from(t.categories).where(eq(t.categories.publicId, row.categoryId))
      : [];
    if (row.categoryId && (!category || held.has('category:' + row.categoryId)))
      unresolved('unknown_category');
    if (new Set(row.variants.map((variant) => variant._id)).size !== row.variants.length)
      unresolved('duplicate_variant_ids');
    if (row.hasVariants && !row.variants.some((variant) => !variant.isRetired && !variant.retiredAt)) {
      if (row.isEnabled !== false && !row.archivedAt) unresolved('no_current_variant');
    }
    if (
      !row.hasVariants &&
      (row.priceRegular == null || row.priceDiscounted == null) &&
      row.isEnabled !== false &&
      !row.archivedAt
    ) {
      unresolved('missing_current_simple_price');
    }
    if (row.stock == null || row.variants.some((variant) => variant.stock == null))
      notes.push('legacy_missing_stock_defaults_to_zero');
    if (row.variants.some((variant) => !variant.createdAt || !variant.updatedAt))
      notes.push('variant_timestamps_not_in_source');
    const [existing] = await db.select().from(t.products).where(eq(t.products.publicId, row._id));
    if (existing) {
      const existingSkus = await db.select().from(t.skus).where(eq(t.skus.productId, existing.id));
      const existingIds = new Set(existingSkus.map((sku) => sku.legacyVariantId));
      if (
        existing.legacyId !== row._id ||
        existing.slug !== row.slug ||
        existing.categoryId !== (category?.id ?? null) ||
        row.variants.some((variant) => !existingIds.has(variant._id))
      )
        unresolved('product_id_or_variant_conflict');
      return 'existing';
    }
    const [product] = await db
      .insert(t.products)
      .values({
        publicId: row._id,
        legacyId: row._id,
        name: row.name,
        slug: row.slug,
        archivedAt: row.archivedAt,
        categoryId: category?.id,
        description: row.description ?? '',
        brand: row.brand,
        featured: row.featured,
        attributes: row.attributes,
        hasVariants: row.hasVariants,
        catalogRevision: row.catalogRevision ?? 0,
        inventoryRevision: row.inventoryRevision ?? 0,
        enabled: row.isEnabled !== false && !row.archivedAt,
        ...stamp(row),
      })
      .returning();
    if (!row.hasVariants || row.stock || row.priceRegular != null || row.priceDiscounted != null) {
      const [base] = await db
        .insert(t.skus)
        .values({
          productId: product.id,
          regularMinor: row.priceRegular,
          sellingMinor: row.priceDiscounted,
          ...stamp(row),
        })
        .returning();
      await db.insert(t.balances).values({ skuId: base.id, onHand: row.stock ?? 0, ...stamp(row) });
      await recordOpening(tx, base.id, row.stock ?? 0, 'Imported MongoDB opening snapshot', row.updatedAt ?? null, product.inventoryRevision);
      if (row.hasVariants && row.stock) notes.push('dormant_base_stock_retained');
    }
    for (const [position, variant] of row.variants.entries()) {
      const retired = !!variant.isRetired || !!variant.retiredAt;
      const [sku] = await db
        .insert(t.skus)
        .values({
          productId: product.id,
          variantId: variant._id,
          legacyVariantId: variant._id,
          label: variant.label,
          previousLabels: variant.previousLabels,
          attributes: variant.attributes,
          position,
          regularMinor: variant.priceRegular,
          sellingMinor: variant.priceDiscounted,
          enabled: !retired && variant.isEnabled !== false,
          retired,
          retiredAt: variant.retiredAt,
          ...stamp(variant),
        })
        .returning();
      await db.insert(t.balances).values({ skuId: sku.id, onHand: variant.stock ?? 0, ...stamp(variant) });
      await recordOpening(tx, sku.id, variant.stock ?? 0, 'Imported MongoDB opening snapshot', variant.updatedAt ?? row.updatedAt ?? null, product.inventoryRevision);
    }
    if (row.images.length) {
      const tuples = new Map<string, Set<string>>();
      for (const asset of row.imageAssets ?? []) {
        if (!asset.publicId) continue;
        const known = tuples.get(asset.url) ?? new Set<string>();
        known.add(asset.publicId);
        tuples.set(asset.url, known);
      }
      await db.insert(t.images).values(
        row.images.map((url, position) => {
          const mapped = tuples.get(url);
          const providerPublicId = mapped?.size === 1 ? [...mapped][0] : null;
          const registered = providerPublicId ? imageRegistry.get(providerPublicId) : undefined;
          const registryConfirmed = registered?.size === 1 && registered.has(url);
          if (!registryConfirmed) notes.push('image_ownership_unconfirmed_at_position_' + position);
          return { productId: product.id, position, url, providerPublicId, registryConfirmed, ...stamp(row) };
        }),
      );
    }
    if (
      row.imagePublicIds?.some((provider) => !row.imageAssets?.some((pair) => pair.publicId === provider))
    ) {
      notes.push('unpaired_provider_ids_retained_in_source_only');
    }
    return 'imported';
  });

  if ((source.settings?.length ?? 0) > 1) {
    report.push({
      source: 'shop_settings',
      id: null,
      status: 'review',
      notes: ['multiple_legacy_singletons'],
    });
  } else {
    await collect('shop_settings', source.settings ?? [], settingsSchema.parse, async ({ db, t }, row) => {
      const [existing] = await db.select().from(t.settings);
      if (existing) {
        if (existing.legacyId !== row._id || existing.deliveryMinor !== row.deliveryChargeBdt)
          unresolved('singleton_conflict');
        return 'existing';
      }
      await db
        .insert(t.settings)
        .values({
          publicId: row._id,
          legacyId: row._id,
          deliveryMinor: row.deliveryChargeBdt,
          ...stamp(row),
        });
      return 'imported';
    });
  }

  await collect('cart', source.carts ?? [], cartSchema.parse, async ({ db, t, a }, row, notes) => {
    const [owner] = await db
      .select()
      .from(a)
      .where(and(eq(a.realm, 'customer'), eq(a.publicId, row.customerId)));
    if (!owner || held.has('customer:' + row.customerId)) unresolved('unknown_customer');
    const [existing] = await db.select().from(t.carts).where(eq(t.carts.accountId, owner.id));
    if (existing) {
      if (existing.legacyId !== row._id) unresolved('multiple_customer_carts');
      return 'existing';
    }
    const [cart] = await db
      .insert(t.carts)
      .values({
        accountId: owner.id,
        publicId: row._id,
        legacyId: row._id,
        revision: row.revision ?? 0,
        ...stamp(row),
      })
      .returning();
    const used = new Set<string>();
    for (const item of row.items) {
      const [product] = await db.select().from(t.products).where(eq(t.products.publicId, item.productId));
      if (!product || held.has('product:' + item.productId)) unresolved('unknown_cart_product');
      if (!item.variantId && product.hasVariants) unresolved('variant_reference_missing');
      const [sku] = await db
        .select()
        .from(t.skus)
        .where(
          and(
            eq(t.skus.productId, product.id),
            item.variantId ? eq(t.skus.variantId, item.variantId) : isNull(t.skus.variantId),
          ),
        );
      if (!sku || used.has(sku.id)) unresolved('missing_or_repeated_cart_sku');
      used.add(sku.id);
      if (!item.lineId) notes.push('generated_stable_line_id');
      await db.insert(t.cartLines).values({
        cartId: cart.id,
        productId: product.id,
        skuId: sku.id,
        quantity: item.quantity,
        lineId:
          item.lineId ??
          hashToken([row._id, item.productId, item.variantId ?? 'base'].join(':')).slice(0, 24),
        ...stamp(row),
      });
    }
    return 'imported';
  });
  return report;
}

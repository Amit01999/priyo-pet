import { and, asc, desc, eq, exists, gt, gte, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { ERROR_CODES } from '../../../config/constants.js';
import { makePublicId } from '../identity/tokens.js';
import { slugify } from '../../../utils/slug.js';
import { buildPageResult } from '../../../utils/pagination.js';
import { createCategorySchema, updateCategorySchema } from '../../../validators/shopCatalog.validators.js';
import {
  accountFor,
  bdt,
  categoryById,
  commerceWrite,
  escapeLike,
  poisha,
  publicId,
  revision,
  type CommerceRepository,
  type CommerceSession,
  type Scope,
} from './repository.js';
import type { CommerceTables } from './schema.js';
import { recordOpening, writeStockEffect } from '../sales/stock.js';

export type Product = CommerceTables['products']['$inferSelect'];
type Sku = CommerceTables['skus']['$inferSelect'];
type Category = CommerceTables['categories']['$inferSelect'];
type Image = CommerceTables['images']['$inferSelect'];
type SkuView = { sku: Sku; stock: number; pharmacy?:boolean };

// A linked shop product cannot expose an unreviewed sibling SKU. Standalone
// commerce fixtures have no workspace schema or pharmacy links.
export function webSku(t:CommerceTables){
  if(t.schema.schemaName!=='priyopet_commerce')return {allowed:sql<boolean>`true`,pharmacy:sql<boolean>`false`};
  const pharmacy=sql<boolean>`EXISTS(SELECT 1 FROM priyopet_workspace.stock_links x
    JOIN priyopet_commerce.skus sibling ON sibling.id=x.sku_id WHERE sibling.product_id=${t.skus.productId})`;
  return {pharmacy,allowed:sql<boolean>`(NOT ${pharmacy} OR EXISTS(
    SELECT 1 FROM priyopet_workspace.stock_links x JOIN priyopet_workspace.medicines med ON med.id=x.medicine_id
    WHERE x.sku_id=${t.skus.id} AND med.archived_at IS NULL AND med.online_policy='approved'))`};
}
function visibleProduct(t:CommerceTables){
  if(t.schema.schemaName!=='priyopet_commerce')return undefined;
  // Preserve the storefront's existing visibility rules for ordinary merchandise.
  return sql`(NOT EXISTS(SELECT 1 FROM priyopet_workspace.stock_links l
    JOIN priyopet_commerce.skus linked ON linked.id=l.sku_id WHERE linked.product_id=${t.products.id})
    OR EXISTS(SELECT 1 FROM ${t.skus} WHERE ${t.skus.productId}=${t.products.id}
      AND ${t.skus.enabled} AND NOT ${t.skus.retired} AND (${t.skus.variantId} IS NOT NULL)=${t.products.hasVariants} AND ${webSku(t).allowed}))`;
}
export type CatalogueQuery = {
  page: number;
  limit: number;
  search?: string;
  sort?: 'name' | 'oldest' | 'newest';
  categorySlug?: string;
  categoryId?: string;
  minPrice?: number | string;
  maxPrice?: number | string;
  inStockOnly?: boolean;
  featured?: boolean;
};

const qty = z.number().int().safe().nonnegative();
const amount = z.union([z.string(), z.number()]).transform(poisha);
// Existing SKU metadata accommodates this additive field without rewriting catalogue history.
const variantImageKey = '__priyopet_gallery_url';
export function variantImage(sku: Sku, gallery: ReadonlySet<string>) {
  const url = sku.variantId ? sku.attributes[variantImageKey] : undefined;
  return url && gallery.has(url) ? url : undefined;
}

const variant = z.object({
  _id: z.string().transform(publicId).optional(),
  label: z.string().trim().min(1),
  attributes: z.record(z.string(),z.string()).optional(),
  priceRegular: amount,
  priceDiscounted: amount,
  stock: qty.optional(),
  imageUrl: z.string().trim().min(1).max(4096).nullable().optional()
    .describe('An image from this product gallery, or null to clear the assignment.'),
  isEnabled: z.boolean().default(true),
});
const createCatalogueProduct = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1).optional(),
  description: z.string().trim().max(4000).optional(),
  categoryId: z.string().transform(publicId).nullable().optional(),
  images: z.array(z.string().trim().min(1)).optional(),
  brand: z.string().trim().optional(),
  attributes: z.record(z.string(),z.string()).optional(),
  hasVariants: z.boolean().optional(),
  featured: z.boolean().optional(),
  priceRegular: amount.optional(),
  priceDiscounted: amount.optional(),
  stock: qty.optional(),
  variants: z.array(variant).optional(),
  isEnabled: z.boolean().optional(),
  inventoryRevision: qty.optional(),
  catalogRevision: qty.optional(),
});
const updateCatalogueProduct = createCatalogueProduct.partial();

function categoryView(row: Category) {
  return {
    _id: row.publicId,
    name: row.name,
    slug: row.slug,
    isActive: row.active,
    archivedAt: row.archivedAt ?? undefined,
    createdAt: row.createdAt ?? undefined,
    updatedAt: row.updatedAt ?? undefined,
  };
}

export async function productRow({ db, t }: Scope, id: string, lock = false, archived = false) {
  const query = db
    .select()
    .from(t.products)
    .where(and(eq(t.products.publicId, publicId(id)), archived ? undefined : isNull(t.products.archivedAt)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw NotFound('Product not found');
  return row;
}

export async function skuRows({ db, t }: Scope, productIds: string[],online=false) {
  if (!productIds.length) return [];
  return db
    .select({ sku: t.skus, stock: t.balances.onHand, pharmacy: online?webSku(t).pharmacy:sql<boolean>`false` })
    .from(t.skus)
    .innerJoin(t.balances, eq(t.skus.id, t.balances.skuId))
    .where(and(inArray(t.skus.productId, productIds),online?webSku(t).allowed:undefined))
    .orderBy(asc(t.skus.position), asc(t.skus.variantId));
}

export async function productImages({ db, t }: Scope, productIds: string[]) {
  if (!productIds.length) return [];
  return db
    .select()
    .from(t.images)
    .where(and(inArray(t.images.productId, productIds), isNull(t.images.detachedAt)))
    .orderBy(asc(t.images.position));
}

function render(
  product: Product,
  categoryId: string | null,
  entries: SkuView[],
  images: Image[],
  staff: boolean,
  accepts: (row: SkuView) => boolean = () => true,
) {
  const base = entries.find((row) => !row.sku.variantId);
  const gallery = new Set(images.map(({ url }) => url));
  const price = (value: bigint | null | undefined) => (value == null ? undefined : bdt(value));
  return {
    _id: product.publicId,
    name: product.name,
    slug: product.slug,
    description: product.description,
    categoryId: categoryId ?? undefined,
    images: images.map((row) => row.url),
    ...(staff?{imageAssets: images.map((row) => ({ url: row.url, publicId: row.providerPublicId ?? undefined })),
    imagePublicIds: [
      ...new Set(images.flatMap((row) => (row.providerPublicId ? [row.providerPublicId] : []))),
    ]}:{}),
    hasVariants: product.hasVariants,
    priceRegular: price(base?.sku.regularMinor),
    priceDiscounted: price(base?.sku.sellingMinor),
    stock: base?.pharmacy ? Number(base.stock>0) : base?.stock ?? 0,
    availabilityOnly: base?.pharmacy || undefined,
    variants: entries
      .filter((row) => row.sku.variantId && !row.sku.retired && (staff || row.sku.enabled) && accepts(row))
      .map(({ sku, stock, pharmacy }) => ({
        _id: sku.variantId!,
        label: sku.label!,
        priceRegular: price(sku.regularMinor),
        priceDiscounted: price(sku.sellingMinor),
        stock: pharmacy ? Number(stock>0) : stock,
        availabilityOnly: pharmacy || undefined,
        imageUrl: variantImage(sku, gallery),
        isEnabled: sku.enabled,
        isRetired: sku.retired,
      })),
    isEnabled: product.enabled,
    ...(staff?{catalogRevision:product.catalogRevision,inventoryRevision:product.inventoryRevision}:{}),
    brand: product.brand ?? undefined,
    featured: product.featured || undefined,
    attributes: Object.keys(product.attributes).length ? product.attributes : undefined,
    archivedAt: product.archivedAt ?? undefined,
    createdAt: product.createdAt ?? undefined,
    updatedAt: product.updatedAt ?? undefined,
  };
}

function group<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

async function renderRows(
  tx: Scope,
  rows: { product: Product; categoryId: string | null }[],
  staff: boolean,
  accepts?: (sku: SkuView) => boolean,
) {
  const ids = rows.map((row) => row.product.id);
  const skus = group(await skuRows(tx, ids,!staff), (row) => row.sku.productId);
  const pictures = group(await productImages(tx, ids), (row) => row.productId);
  return rows.map(({ product, categoryId }) =>
    render(product, categoryId, skus.get(product.id) ?? [], pictures.get(product.id) ?? [], staff, accepts),
  );
}

function visibleCategory(t: CommerceTables) {
  return or(
    isNull(t.products.categoryId),
    and(eq(t.categories.active, true), isNull(t.categories.archivedAt)),
  );
}

export async function cataloguePage(tx: Scope, query: CatalogueQuery, staff: boolean) {
  const { db, t } = tx;
  const min = query.minPrice === undefined ? undefined : poisha(query.minPrice);
  const max = query.maxPrice === undefined ? undefined : poisha(query.maxPrice);
  if (min !== undefined && max !== undefined && min > max)
    throw BadRequest('Maximum price must be at least the minimum price');
  const filterSku = min !== undefined || max !== undefined || !!query.inStockOnly;
  const searchTerms = query.search?.trim().split(/\s+/).filter(Boolean).slice(0, 10) ?? [];
  const filter = and(
    isNull(t.products.archivedAt),
    staff ? undefined : eq(t.products.enabled, true),
    staff ? undefined : visibleCategory(t),
    staff ? undefined : visibleProduct(t),
    query.categorySlug === undefined ? undefined : eq(t.categories.slug, query.categorySlug),
    query.categoryId === undefined ? undefined : eq(t.categories.publicId, publicId(query.categoryId)),
    query.featured === undefined ? undefined : eq(t.products.featured, query.featured),
    ...searchTerms.map((term) =>
      or(ilike(t.products.name, escapeLike(term)), ilike(t.products.description, escapeLike(term))),
    ),
    filterSku
      ? exists(
          db
            .select({ id: t.skus.id })
            .from(t.skus)
            .innerJoin(t.balances, eq(t.balances.skuId, t.skus.id))
            .where(
              and(
                eq(t.skus.productId, t.products.id),
                eq(t.skus.enabled, true),
                eq(t.skus.retired, false),
                staff ? undefined : webSku(t).allowed,
                sql`(${t.skus.variantId} IS NOT NULL) = ${t.products.hasVariants}`,
                min === undefined ? undefined : gte(t.skus.sellingMinor, min),
                max === undefined ? undefined : lte(t.skus.sellingMinor, max),
                query.inStockOnly ? gt(t.balances.onHand, 0) : undefined,
              ),
            ),
        )
      : undefined,
  );
  const order =
    query.sort === 'name'
      ? [asc(t.products.name), asc(t.products.publicId)]
      : query.sort === 'oldest'
        ? [sql`${t.products.createdAt} ASC NULLS FIRST`, asc(t.products.publicId)]
        : [sql`${t.products.createdAt} DESC NULLS LAST`, desc(t.products.publicId)];
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(t.products)
    .leftJoin(t.categories, eq(t.products.categoryId, t.categories.id))
    .where(filter);
  const rows = await db
    .select({ product: t.products, categoryId: t.categories.publicId })
    .from(t.products)
    .leftJoin(t.categories, eq(t.products.categoryId, t.categories.id))
    .where(filter)
    .orderBy(...order)
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);
  const data = await renderRows(
    tx,
    rows,
    staff,
    filterSku
      ? ({ sku, stock }) =>
          (!query.inStockOnly || stock > 0) &&
          (min === undefined || (sku.sellingMinor !== null && sku.sellingMinor >= min)) &&
          (max === undefined || (sku.sellingMinor !== null && sku.sellingMinor <= max))
      : undefined,
  );
  return buildPageResult(data, count.n, query.page, query.limit);
}

async function historicalView(tx: Scope, product: Product) {
  const [category] = product.categoryId
    ? await tx.db.select().from(tx.t.categories).where(eq(tx.t.categories.id, product.categoryId))
    : [];
  const [result] = await renderRows(tx, [{ product, categoryId: category?.publicId ?? null }], true);
  return result;
}

async function applyImages(tx: Scope, product: Product, urls: string[], now: Date, staffId: string) {
  const { db, t } = tx;
  await db.execute(sql`SELECT set_config('priyopet.asset_actor', ${staffId}, true)`);
  const current = await productImages(tx, [product.id]);
  const candidates = group(current, (row) => row.url);
  await db
    .update(t.images)
    .set({ detachedAt: now, updatedAt: now })
    .where(and(eq(t.images.productId, product.id), isNull(t.images.detachedAt)));
  if (urls.length)
    await db.insert(t.images).values(
      urls.map((url, position) => {
        const known = candidates.get(url)?.shift();
        return {
          productId: product.id,
          url,
          position,
          providerPublicId: known?.providerPublicId,
          registryConfirmed: known?.registryConfirmed ?? false,
        };
      }),
    );
}

async function insertSku(tx: Scope, data: CommerceTables['skus']['$inferInsert'], onHand: number) {
  const [sku] = await tx.db.insert(tx.t.skus).values(data).returning();
  await tx.db.insert(tx.t.balances).values({ skuId: sku.id, onHand });
  await recordOpening(tx, sku.id, onHand, 'Catalogue opening balance', sku.createdAt);
  return sku;
}

async function replaceVariants(
  tx: Scope,
  product: Product,
  current: SkuView[],
  next: z.infer<typeof variant>[],
  versioned: boolean,
  staffId: string,
  inventoryRevision: number,
  now: Date,
  gallery: ReadonlySet<string>,
) {
  const existing = current.filter((row) => row.sku.variantId);
  const touched = new Set<string>();
  let stockChanged = false;
  for (let position = 0; position < next.length; position++) {
    const v = next[position];
    const candidates = existing.filter(
      ({ sku }) => !sku.retired && (v._id ? sku.variantId === v._id : !versioned && sku.label === v.label),
    );
    const prev = candidates[0];
    if (candidates.length > 1 || (v._id && !prev) || (prev && touched.has(prev.sku.id))) {
      throw BadRequest('Invalid or ambiguous variant identifier');
    }
    if (!prev && existing.length && !versioned)
      throw BadRequest('Reload the product before changing variant identities');
    const image = v.imageUrl === undefined && prev ? variantImage(prev.sku, gallery) : v.imageUrl;
    if (image && !gallery.has(image)) throw BadRequest('Choose an image from this product gallery');
    const attributes = { ...(v.attributes ?? prev?.sku.attributes) };
    delete attributes[variantImageKey];
    if (image) attributes[variantImageKey] = image;
    const fields = {
      label: v.label,
      regularMinor: v.priceRegular,
      sellingMinor: v.priceDiscounted,
      enabled: v.isEnabled,
      attributes,
      position,
      updatedAt: now,
    };
    if (!prev) {
      await insertSku(tx, { productId: product.id, variantId: makePublicId(), ...fields }, v.stock ?? 0);
      stockChanged = true;
      continue;
    }
    touched.add(prev.sku.id);
    const previousLabels =
      v.label === prev.sku.label
        ? prev.sku.previousLabels
        : [...new Set([...prev.sku.previousLabels, prev.sku.label!])];
    await tx.db
      .update(tx.t.skus)
      .set({ ...fields, previousLabels })
      .where(eq(tx.t.skus.id, prev.sku.id));
    if (versioned && v.stock !== undefined && v.stock !== prev.stock) {
      await writeStockEffect(tx, { skuId: prev.sku.id, key: `adjust:${inventoryRevision}`, kind: 'Adjustment',
        absolute: v.stock, revision: inventoryRevision, actor: staffId, reason: 'Versioned variant adjustment', occurredAt: now });
      stockChanged = true;
    }
    if (prev.sku.enabled !== v.isEnabled) stockChanged = true;
  }
  const removed = existing.filter((row) => !row.sku.retired && !touched.has(row.sku.id));
  if (removed.length) {
    await tx.db
      .update(tx.t.skus)
      .set({ retired: true, retiredAt: now, enabled: false, updatedAt: now })
      .where(
        inArray(
          tx.t.skus.id,
          removed.map((row) => row.sku.id),
        ),
      );
  }
  return stockChanged || removed.length > 0;
}

export function commerceCatalogue(repository: CommerceRepository) {
  async function save(staff: CommerceSession, payload: unknown, id?: string, protectImages = false) {
    const input = (id ? updateCatalogueProduct : createCatalogueProduct).parse(payload);
    return commerceWrite(repository, async (tx) => {
      await accountFor(tx, staff, 'staff');
      const { db, t } = tx;
      const before = id && (await productRow(tx, id, true));
      const previous = before || undefined;
      const now = new Date();
      const versioned = input.inventoryRevision !== undefined;
      if (previous) {
        if (input.variants?.some(v => v.imageUrl !== undefined) && input.catalogRevision === undefined)
          throw Conflict('Reload the product before changing variant images', ERROR_CODES.WORKFLOW_CONFLICT);
        revision(
          input.catalogRevision,
          previous.catalogRevision,
          'This product was edited. Reload it before saving.',
        );
        if (versioned && (input.stock !== undefined || input.variants?.some((v) => v.stock !== undefined))) {
          revision(
            input.inventoryRevision,
            previous.inventoryRevision,
            'Inventory changed. Reload this product before adjusting stock.',
          );
        }
      }
      let categoryId = previous?.categoryId ?? null;
      if (input.categoryId === null) categoryId = null;
      else if (input.categoryId !== undefined) {
        // An archived category link may survive a metadata edit, but new links require a current category.
        const [existing] = categoryId
          ? await db.select().from(t.categories).where(eq(t.categories.id, categoryId))
          : [];
        if (existing?.publicId !== input.categoryId)
          categoryId = (await categoryById(tx, input.categoryId, true)).id;
      }
      const hasVariants = input.hasVariants ?? previous?.hasVariants ?? false;
      const meta = {
        name: input.name ?? previous?.name ?? '',
        slug: input.slug ? slugify(input.slug) : (previous?.slug ?? slugify(input.name ?? '')),
        categoryId,
        hasVariants,
        description: input.description ?? previous?.description ?? '',
        brand: input.brand ?? previous?.brand ?? null,
        attributes: input.attributes ?? previous?.attributes ?? {},
        featured: input.featured ?? previous?.featured ?? false,
        enabled: input.isEnabled ?? previous?.enabled ?? true,
        updatedAt: now,
      };
      const [inserted] = previous
        ? [previous]
        : await db
            .insert(t.products)
            .values({ publicId: makePublicId(), ...meta })
            .returning();
      const current = await skuRows(tx, [inserted.id]);
      const gallery = input.images ?? (await productImages(tx, [inserted.id])).map(({ url }) => url);
      const base = current.find((row) => row.sku.variantId === null);
      const regular = input.priceRegular ?? base?.sku.regularMinor ?? null;
      const selling = input.priceDiscounted ?? base?.sku.sellingMinor ?? null;
      if (!hasVariants && (regular === null || selling === null))
        throw BadRequest('Regular and selling prices are required');
      if (
        hasVariants &&
        (input.variants?.length ?? current.filter((row) => row.sku.variantId && !row.sku.retired).length) ===
          0
      ) {
        throw BadRequest('At least one variant is required');
      }
      let stockChanged = previous?.enabled !== meta.enabled || previous?.hasVariants !== hasVariants;
      if (base) {
        if (input.priceRegular !== undefined || input.priceDiscounted !== undefined) {
          await db
            .update(t.skus)
            .set({ regularMinor: regular, sellingMinor: selling, updatedAt: now })
            .where(eq(t.skus.id, base.sku.id));
        }
        if (versioned && input.stock !== undefined && input.stock !== base.stock) {
          const inventoryRevision = inserted.inventoryRevision + 1;
          await writeStockEffect(tx, { skuId: base.sku.id, key: `adjust:${inventoryRevision}`, kind: 'Adjustment',
            absolute: input.stock, revision: inventoryRevision, actor: staff.accountId, reason: 'Versioned product adjustment', occurredAt: now });
          stockChanged = true;
        }
      } else if (!hasVariants || regular !== null || selling !== null || input.stock !== undefined) {
        await insertSku(
          tx,
          { productId: inserted.id, regularMinor: regular, sellingMinor: selling },
          !previous || versioned ? (input.stock ?? 0) : 0,
        );
        stockChanged = true;
      }
      if (input.variants) {
        stockChanged =
          (await replaceVariants(tx, inserted, current, input.variants, !previous || versioned,
            staff.accountId, inserted.inventoryRevision + 1, now, new Set(gallery))) ||
          stockChanged;
      }
      if (input.images) {
        if (previous && protectImages) {
          const currentUrls = (await productImages(tx, [inserted.id])).map(({ url }) => url);
          const changed = currentUrls.length !== input.images.length || currentUrls.some((url, i) => url !== input.images![i]);
          if (changed && input.catalogRevision === undefined)
            throw Conflict('Reload the product before changing its images', ERROR_CODES.WORKFLOW_CONFLICT);
          if (changed) await applyImages(tx, inserted, input.images, now, staff.accountId);
        } else {
          await applyImages(tx, inserted, input.images, now, staff.accountId);
        }
        // Clear mappings for removed gallery entries even on gallery-only edits.
        await db.execute(sql`UPDATE ${t.skus}
          SET attributes=attributes-${variantImageKey}::text, updated_at=${now.toISOString()}::timestamptz
          WHERE product_id=${inserted.id} AND NOT retired AND attributes ? ${variantImageKey}
            AND NOT EXISTS (SELECT 1 FROM ${t.images} p WHERE p.product_id=${inserted.id}
              AND p.detached_at IS NULL AND p.url=attributes->>${variantImageKey})`);
      }
      const [updated] = previous
        ? await db
            .update(t.products)
            .set({
              ...meta,
              catalogRevision: previous.catalogRevision + 1,
              inventoryRevision: previous.inventoryRevision + (stockChanged ? 1 : 0),
            })
            .where(eq(t.products.id, inserted.id))
            .returning()
        : [inserted];
      return historicalView(tx, updated);
    });
  }

  return {
    list: (query: CatalogueQuery) => repository.read((tx) => cataloguePage(tx, query, false)),
    listAdmin: (staff: CommerceSession, query: CatalogueQuery) =>
      repository.read(async (tx) => {
        await accountFor(tx, staff, 'staff');
        return cataloguePage(tx, query, true);
      }),
    detail: (slug: string) =>
      repository.read(async (tx) => {
        const { db, t } = tx;
        const publicFilter = and(
          eq(t.products.enabled, true),
          isNull(t.products.archivedAt),
          visibleCategory(t),visibleProduct(t),
        );
        const joined = () =>
          db
            .select({ product: t.products, categoryId: t.categories.publicId })
            .from(t.products)
            .leftJoin(t.categories, eq(t.products.categoryId, t.categories.id));
        const [row] = await joined().where(and(publicFilter, eq(t.products.slug, slug)));
        if (!row) throw NotFound('Product not found');
        const related = await joined()
          .where(
            and(
              publicFilter,
              ne(t.products.id, row.product.id),
              row.product.categoryId ? eq(t.products.categoryId, row.product.categoryId) : undefined,
            ),
          )
          .orderBy(asc(t.products.publicId))
          .limit(4);
        const [product, ...rest] = await renderRows(tx, [row, ...related], false);
        return { product, related: rest };
      }),
    detailAdmin: (staff: CommerceSession, id: string) =>
      repository.read(async (tx) => {
        await accountFor(tx, staff, 'staff');
        return historicalView(tx, await productRow(tx, id));
      }),
    createProduct: (staff: CommerceSession, input: unknown) => save(staff, input),
    updateProduct: (staff: CommerceSession, id: string, input: unknown) => save(staff, input, id),
    updateProductCompatible: (staff: CommerceSession, id: string, input: unknown) => save(staff, input, id, true),
    appendImages: (staff: CommerceSession, id: string, raw: unknown) => commerceWrite(repository, async (tx) => {
      await accountFor(tx, staff, 'staff');
      const product = await productRow(tx, id, true);
      const incoming = z.array(z.string().trim().min(1).max(2048)).min(1).max(30).parse(raw);
      const current = (await productImages(tx, [product.id])).map(({ url }) => url);
      const additions = [...new Set(incoming)].filter((url) => !current.includes(url));
      if (additions.length) {
        const at = new Date();
        await applyImages(tx, product, [...current, ...additions], at, staff.accountId);
        const [updated] = await tx.db.update(tx.t.products).set({ catalogRevision: product.catalogRevision + 1, updatedAt: at })
          .where(eq(tx.t.products.id, product.id)).returning();
        return historicalView(tx, updated);
      }
      return historicalView(tx, product);
    }),
    replaceImages: (staff: CommerceSession, id: string, images: unknown, expected: number) =>
      save(staff, { images: z.array(z.string().trim().min(1).max(2048)).max(30).parse(images), catalogRevision: qty.parse(expected) }, id),
    archiveProduct: (staff: CommerceSession, id: string) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const row = await productRow(tx, id, true);
        const now = new Date();
        await tx.db
          .update(tx.t.products)
          .set({
            enabled: false,
            archivedAt: now,
            updatedAt: now,
            catalogRevision: row.catalogRevision + 1,
            inventoryRevision: row.inventoryRevision + 1,
          })
          .where(eq(tx.t.products.id, row.id));
      }),
    setStock: (
      staff: CommerceSession,
      id: string,
      variantId: string | null,
      stock: number,
      expected: number,
    ) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const row = await productRow(tx, id, true);
        revision(
          qty.parse(expected),
          row.inventoryRevision,
          'Inventory changed. Reload this product before adjusting stock.',
        );
        if (Boolean(variantId) !== row.hasVariants) throw BadRequest('Invalid inventory target');
        const sku = (await skuRows(tx, [row.id])).find(
          ({ sku }) => !sku.retired && sku.variantId === (variantId ? publicId(variantId) : null),
        );
        if (!sku) throw NotFound('Inventory target not found');
        const onHand = qty.parse(stock);
        const now = new Date();
        if (!(await writeStockEffect(tx, { skuId: sku.sku.id, key: `adjust:${row.inventoryRevision + 1}`,
          kind: 'Adjustment', absolute: onHand, revision: row.inventoryRevision + 1, actor: staff.accountId,
          reason: 'Explicit staff stock adjustment', occurredAt: now }))) {
          return { skuId: sku.sku.id, onHand, inventoryRevision: row.inventoryRevision };
        }
        await tx.db
          .update(tx.t.products)
          .set({ inventoryRevision: row.inventoryRevision + 1, updatedAt: now })
          .where(eq(tx.t.products.id, row.id));
        return { skuId: sku.sku.id, onHand, inventoryRevision: row.inventoryRevision + 1 };
      }),
    categories: (staff?: CommerceSession, query?: { page: number; limit: number; search?: string }) =>
      repository.read(async ({ db, t, a }) => {
        if (staff) await accountFor({ db, a }, staff, 'staff');
        const filter = and(
          isNull(t.categories.archivedAt),
          staff ? undefined : eq(t.categories.active, true),
          query?.search ? ilike(t.categories.name, escapeLike(query.search)) : undefined,
        );
        const select = db
          .select()
          .from(t.categories)
          .where(filter)
          .orderBy(asc(t.categories.name), asc(t.categories.publicId));
        if (!query) return (await select).map(categoryView);
        const rows = await select.limit(query.limit).offset((query.page - 1) * query.limit);
        return buildPageResult(
          rows.map(categoryView),
          await db.$count(t.categories, filter),
          query.page,
          query.limit,
        );
      }),
    createCategory: (staff: CommerceSession, value: unknown) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const input = createCategorySchema.parse(value);
        const [row] = await tx.db
          .insert(tx.t.categories)
          .values({
            publicId: makePublicId(),
            name: input.name,
            slug: slugify(input.slug ?? input.name),
            active: input.isActive ?? true,
          })
          .returning();
        return categoryView(row);
      }),
    updateCategory: (staff: CommerceSession, id: string, value: unknown) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const input = updateCategorySchema.parse(value);
        const [row] = await tx.db
          .update(tx.t.categories)
          .set({
            name: input.name,
            slug: input.slug === undefined ? undefined : slugify(input.slug),
            active: input.isActive,
            updatedAt: new Date(),
          })
          .where(and(eq(tx.t.categories.publicId, publicId(id)), isNull(tx.t.categories.archivedAt)))
          .returning();
        if (!row) throw NotFound('Category not found');
        return categoryView(row);
      }),
    archiveCategory: (staff: CommerceSession, id: string) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const now = new Date();
        const [row] = await tx.db
          .update(tx.t.categories)
          .set({ active: false, archivedAt: now, updatedAt: now })
          .where(and(eq(tx.t.categories.publicId, publicId(id)), isNull(tx.t.categories.archivedAt)))
          .returning();
        if (!row) throw NotFound('Category not found');
      }),
  };
}

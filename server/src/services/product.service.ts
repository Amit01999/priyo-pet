import { Types } from 'mongoose';
import { Product, type ProductDoc, type ProductVariant } from '../models/Product.model.js';
import { Category } from '../models/Category.model.js';
import { NotFound, Conflict, BadRequest } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { buildPageResult, type PageResult } from '../utils/pagination.js';
import { slugify } from '../utils/slug.js';
import { resolveProductImages, retireUnusedImage, withProductImages } from './productImages.service.js';
import { stockRevisionFilter } from './stockMovement.service.js';
import type {
  CreateProductInput,
  UpdateProductInput,
  ListProductsQuery,
} from '../validators/shopCatalog.validators.js';

function catalogSort(sort?: string): Record<string, 1 | -1> {
  if (sort === 'name') return { name: 1, _id: 1 };
  if (sort === 'oldest') return { createdAt: 1, _id: 1 };
  return { createdAt: -1, _id: -1 };
}

function catalogSearch(search?: string) {
  if (!search) return {};
  return { $and: search.split(/\s+/).slice(0, 10).map(token => {
    const pattern = { $regex: token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    return { $or: [{ name: pattern }, { description: pattern }] };
  }) };
}

async function activeCategoryIds() {
  const categories = await Category.find({ isActive: true, archivedAt: { $exists: false } }).select('_id').lean();
  return categories.map(category => category._id);
}

function catalogView(product: ProductDoc, staff = false): ProductDoc {
  return {
    ...product,
    variants: product.variants.filter(variant => !variant.isRetired && (staff || variant.isEnabled !== false))
      .map(({ previousLabels: _previousLabels, ...variant }) => variant),
  };
}

export async function listProducts(query: ListProductsQuery): Promise<PageResult<ProductDoc>> {
  const filter: Record<string, unknown> = { isEnabled: true, archivedAt: { $exists: false }, ...catalogSearch(query.search) };

  if (query.categorySlug) {
    const category = await Category.findOne({ slug: query.categorySlug, isActive: true, archivedAt: { $exists: false } }).lean();
    if (!category) return buildPageResult([], 0, query.page, query.limit);
    filter.categoryId = category._id;
  } else {
    filter.categoryId = { $in: [null, ...await activeCategoryIds()] };
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined || query.inStockOnly) {
    const range: Record<string, number> = {};
    if (query.minPrice !== undefined) range.$gte = query.minPrice;
    if (query.maxPrice !== undefined) range.$lte = query.maxPrice;
    const conditions = {
      ...(Object.keys(range).length ? { priceDiscounted: range } : {}),
      ...(query.inStockOnly ? { stock: { $gt: 0 } } : {}),
    };
    filter.$or = [
      { hasVariants: { $ne: true }, ...conditions },
      { hasVariants: true, variants: { $elemMatch: { ...conditions, isEnabled: { $ne: false }, isRetired: { $ne: true } } } },
    ];
  }

  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Product.find(filter).sort(catalogSort(query.sort)).skip(skip).limit(query.limit).lean<ProductDoc[]>(),
    Product.countDocuments(filter),
  ]);

  const views = data.map(product => {
    const view = catalogView(product);
    if (view.hasVariants && filter.$or) view.variants = view.variants.filter(variant =>
      (!query.inStockOnly || variant.stock > 0) &&
      (query.minPrice === undefined || variant.priceDiscounted >= query.minPrice) &&
      (query.maxPrice === undefined || variant.priceDiscounted <= query.maxPrice));
    return view;
  });
  return buildPageResult(views, total, query.page, query.limit);
}

export async function getProductBySlug(slug: string): Promise<ProductDoc> {
  const product = await Product.findOne({ slug, isEnabled: true, archivedAt: { $exists: false } }).lean<ProductDoc>();
  if (!product || product.categoryId && !await Category.exists({ _id: product.categoryId, isActive: true, archivedAt: { $exists: false } })) {
    throw NotFound('Product not found');
  }
  return catalogView(product);
}

export async function getRelatedProducts(product: ProductDoc, limit = 4): Promise<ProductDoc[]> {
  const filter: Record<string, unknown> = { isEnabled: true, archivedAt: { $exists: false }, _id: { $ne: product._id } };
  if (product.categoryId) filter.categoryId = product.categoryId;
  else filter.categoryId = { $in: [null, ...await activeCategoryIds()] };
  return (await Product.find(filter).limit(limit).lean<ProductDoc[]>()).map(product => catalogView(product));
}

// --- Admin ---

export async function listProductsAdmin(query: {
  page: number;
  limit: number;
  search?: string;
  categoryId?: string;
  sort?: string;
}): Promise<PageResult<ProductDoc>> {
  const filter: Record<string, unknown> = { archivedAt: { $exists: false }, ...catalogSearch(query.search) };
  if (query.categoryId) filter.categoryId = query.categoryId;

  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Product.find(filter).sort(catalogSort(query.sort)).skip(skip).limit(query.limit).lean<ProductDoc[]>(),
    Product.countDocuments(filter),
  ]);
  return buildPageResult(data.map(product => catalogView(product, true)), total, query.page, query.limit);
}

export async function getProductByIdAdmin(id: string): Promise<ProductDoc> {
  const product = await Product.findOne({ _id: id, archivedAt: { $exists: false } }).lean<ProductDoc>();
  if (!product) throw NotFound('Product not found');
  return catalogView(product, true);
}

export async function createProduct(input: CreateProductInput, staffId?: string): Promise<ProductDoc> {
  const create = async () => {
    if (input.categoryId && !await Category.exists({ _id: input.categoryId, archivedAt: { $exists: false } })) {
      throw NotFound('Category not found');
    }
    const slug = input.slug ? slugify(input.slug) : slugify(input.name);
    const product = await Product.create({ ...input, ...await resolveProductImages(input.images, staffId), slug });
    return product.toObject() as unknown as ProductDoc;
  };
  return input.images.length ? withProductImages(create) : create();
}

export async function updateProduct(id: string, input: UpdateProductInput, staffId?: string): Promise<ProductDoc> {
  return input.images ? withProductImages(() => saveProduct(id, input, staffId)) : saveProduct(id, input, staffId);
}

async function saveProduct(id: string, input: UpdateProductInput, staffId?: string): Promise<ProductDoc> {
  const { inventoryRevision, catalogRevision, stock, variants, images, imagePublicIds: _imagePublicIds, ...fields } = input;
  const adjustsStock = inventoryRevision !== undefined && (stock !== undefined || variants?.some(variant => !!variant._id && variant.stock !== undefined));
  for (let attempt = 0; attempt < 20; attempt++) {
    const previous = await Product.findOne({ _id: id, archivedAt: { $exists: false } })
      .select('+variants.previousLabels').lean<ProductDoc>();
    if (!previous) throw NotFound('Product not found');
    if (fields.categoryId && fields.categoryId !== String(previous.categoryId) &&
      !await Category.exists({ _id: fields.categoryId, archivedAt: { $exists: false } })) throw NotFound('Category not found');
    const revision = previous.inventoryRevision ?? 0;
    if (catalogRevision !== undefined && catalogRevision !== (previous.catalogRevision ?? 0)) {
      throw Conflict('This product was edited. Reload it before saving.', ERROR_CODES.WORKFLOW_CONFLICT);
    }
    if (adjustsStock && inventoryRevision !== revision) {
      throw Conflict('Inventory changed. Reload this product before adjusting stock.', ERROR_CODES.WORKFLOW_CONFLICT);
    }
    const nextVariants = variants ? mergeVariants(previous.variants, variants, inventoryRevision !== undefined) : previous.variants;
    const hasVariants = fields.hasVariants ?? previous.hasVariants;
    if (hasVariants && !nextVariants.some(variant => !variant.isRetired)) throw BadRequest('At least one variant is required');
    if (!hasVariants && (fields.priceRegular ?? previous.priceRegular) === undefined) throw BadRequest('Regular price is required');
    if (!hasVariants && (fields.priceDiscounted ?? previous.priceDiscounted) === undefined) throw BadRequest('Selling price is required');
    const patch = {
      ...fields,
      ...(images ? await resolveProductImages(images, staffId, previous) : {}),
      ...(fields.slug ? { slug: slugify(fields.slug) } : {}),
      ...(variants ? { variants: nextVariants } : {}),
      ...(inventoryRevision !== undefined && stock !== undefined ? { stock } : {}),
    };
    const product = await Product.findOneAndUpdate(
      { _id: id, inventoryRevision: stockRevisionFilter(revision), archivedAt: { $exists: false } },
      { $set: patch, $inc: { inventoryRevision: 1, catalogRevision: 1 } },
      { new: true, runValidators: true },
    ).lean<ProductDoc>();
    if (!product) continue;

    if (images) {
      const kept = new Set(product.imagePublicIds ?? []);
      for (const pid of previous.imagePublicIds ?? []) if (pid && !kept.has(pid)) await retireUnusedImage(pid);
    }
    return catalogView(product, true);
  }
  throw Conflict('Product is changing. Please retry.', ERROR_CODES.WORKFLOW_CONFLICT);
}

function mergeVariants(current: ProductVariant[], updates: NonNullable<UpdateProductInput['variants']>, versioned: boolean) {
  const used = new Set<string>();
  const variants = updates.map(({ _id, stock, ...fields }): ProductVariant => {
    const matching = current.filter(variant => !variant.isRetired && (_id ? String(variant._id) === _id : !versioned && variant.label === fields.label));
    if (matching.length > 1 || (_id && matching.length !== 1)) throw BadRequest('Invalid or ambiguous variant identifier');
    const previous = matching[0];
    if (!previous) {
      if (!versioned && current.length) throw BadRequest('Reload the product before changing variant identities');
      return { _id: new Types.ObjectId(), ...fields, stock: stock ?? 0 };
    }
    if (used.has(String(previous._id))) throw BadRequest('Variant was included more than once');
    used.add(String(previous._id));
    const previousLabels = fields.label !== previous.label
      ? [...new Set([...(previous.previousLabels ?? []), previous.label])] : previous.previousLabels;
    return { ...previous, ...fields, previousLabels, stock: versioned ? stock ?? previous.stock : previous.stock };
  });
  return [...variants, ...current.filter(variant => !used.has(String(variant._id)))
    .map(variant => ({ ...variant, isRetired: true, isEnabled: false }))];
}

export async function deleteProduct(id: string): Promise<void> {
  await withProductImages(async () => {
    const result = await Product.findOneAndUpdate(
      { _id: id, archivedAt: { $exists: false } },
      { $set: { archivedAt: new Date(), isEnabled: false, slug: `~archived~${id}`, images: [], imagePublicIds: [], imageAssets: [] }, $inc: { inventoryRevision: 1 } },
    ).lean<ProductDoc>();
    if (!result) throw NotFound('Product not found');
    for (const pid of result.imagePublicIds ?? []) if (pid) await retireUnusedImage(pid);
  });
}

// --- Pricing/stock helpers shared by cart + order services ---

export interface ResolvedPricing {
  label: string | null;
  priceRegular: number;
  priceDiscounted: number;
  stock: number;
  variantId: Types.ObjectId | null;
}

export function resolvePricing(product: ProductDoc, variantId?: string | null): ResolvedPricing {
  if (product.hasVariants) {
    if (!variantId) throw Conflict('Please select a variant for this product', ERROR_CODES.VALIDATION_ERROR);
    const matching = product.variants.filter(v => String(v._id) === String(variantId));
    const variant = matching[0];
    if (matching.length !== 1 || variant.isRetired || variant.isEnabled === false) throw NotFound('Selected variant is unavailable');
    return {
      label: variant.label,
      priceRegular: variant.priceRegular,
      priceDiscounted: variant.priceDiscounted,
      stock: variant.stock,
      variantId: variant._id,
    };
  }
  if (variantId) throw NotFound('Selected variant no longer exists');
  if (product.priceRegular === undefined || product.priceDiscounted === undefined) throw NotFound('Product pricing is unavailable');
  return {
    label: null,
    priceRegular: product.priceRegular,
    priceDiscounted: product.priceDiscounted,
    stock: product.stock ?? 0,
    variantId: null,
  };
}

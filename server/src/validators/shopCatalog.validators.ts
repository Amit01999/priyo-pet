import { z } from 'zod';
import { objectId, numberInput } from './primitives.js';

const price = numberInput.pipe(z.number().min(0).max(Number.MAX_SAFE_INTEGER));
const productSort = z.enum(['newest', 'oldest', 'name']).default('newest');

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required'),
  slug: z.string().trim().min(1).optional(),
  isActive: z.boolean().optional(),
});
export const updateCategorySchema = createCategorySchema.partial();

const variantInputSchema = z.object({
  label: z.string().trim().min(1, 'Variant label is required'),
  priceRegular: price,
  priceDiscounted: price,
  stock: numberInput.pipe(z.number().int().safe().min(0)),
  isEnabled: z.boolean().optional(),
});

const productCreationFields = z.object({
    name: z.string().trim().min(1, 'Product name is required'),
    slug: z.string().trim().min(1).optional(),
    description: z.string().trim().max(4000).optional(),
    categoryId: objectId.optional(),
    images: z.array(z.string().trim().min(1)).default([]),
    imagePublicIds: z.array(z.string().trim().min(1)).default([]),
    hasVariants: z.boolean().default(false),
    priceRegular: price.optional(),
    priceDiscounted: price.optional(),
    stock: numberInput.pipe(z.number().int().safe().min(0)).optional(),
    variants: z.array(variantInputSchema).default([]),
    isEnabled: z.boolean().default(true),
  });
function requireProductPrices(v: Pick<z.infer<typeof productCreationFields>,'hasVariants'|'priceRegular'|'priceDiscounted'|'variants'>,
  context: z.RefinementCtx) {
  if(!v.hasVariants && (v.priceRegular===undefined || v.priceDiscounted===undefined)) context.addIssue({
    code:'custom',message:'priceRegular and priceDiscounted are required for a product without variants',path:['priceRegular'],
  });
  if(v.hasVariants && !v.variants.length) context.addIssue({
    code:'custom',message:'At least one variant is required when hasVariants is true',path:['variants'],
  });
}
const galleryAssignment=z.string().trim().min(1).max(4096).nullable().optional()
  .describe('An image from this product gallery, or null to clear the assignment.');
export const createProductSchema = productCreationFields.superRefine(requireProductPrices);
export const createPostgresProductSchema = productCreationFields.extend({
  variants:z.array(variantInputSchema.extend({imageUrl:galleryAssignment})).default([]),
}).superRefine(requireProductPrices);
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({
  name: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(1).optional(),
  description: z.string().trim().max(4000).optional(),
  categoryId: objectId.nullable().optional(),
  images: z.array(z.string().trim().min(1)).optional(),
  imagePublicIds: z.array(z.string().trim().min(1)).optional(),
  hasVariants: z.boolean().optional(),
  priceRegular: price.optional(),
  priceDiscounted: price.optional(),
  stock: numberInput.pipe(z.number().int().safe().min(0)).optional(),
  inventoryRevision: z.number().int().nonnegative().optional(),
  catalogRevision: z.number().int().nonnegative().optional(),
  variants: z.array(variantInputSchema.partial({ stock: true }).extend({
    _id: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  })).optional(),
  isEnabled: z.boolean().optional(),
});
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export const updatePostgresProductSchema = updateProductSchema.extend({
  variants:z.array(variantInputSchema.partial({stock:true}).extend({
    _id:objectId.optional(),imageUrl:galleryAssignment,
  })).optional(),
});

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(160).optional(),
  categorySlug: z.string().trim().min(1).max(160).optional(),
  minPrice: price.optional(),
  maxPrice: price.optional(),
  inStockOnly: z.enum(['true', 'false', '1', '0']).transform(flag => flag === 'true' || flag === '1').optional(),
  sort: productSort,
}).refine(v => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, {
  path: ['maxPrice'], message: 'Maximum price must be at least the minimum price',
});
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;

export const adminListProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(160).optional(),
  categoryId: objectId.optional(),
  sort: productSort,
});

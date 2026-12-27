import type { ProductFormInput } from './api/adminShop.api';
import type { Product } from './api/types';

export function productInventoryEdit(product: Product, input: ProductFormInput): ProductFormInput {
  const variants = new Map(product.variants.map(variant => [variant._id, variant]));
  return {
    ...input,
    inventoryRevision: product.inventoryRevision ?? 0,
    catalogRevision: product.catalogRevision ?? 0,
    stock: input.hasVariants || input.stock === (product.stock ?? 0) ? undefined : input.stock,
    variants: input.variants.map(variant => {
      const original = variant._id ? variants.get(variant._id) : undefined;
      return { ...variant, stock: original?.stock === variant.stock ? undefined : variant.stock };
    }),
  };
}

import { z } from 'zod';

const id = z.string().regex(/^[a-f\d]{24}$/i).transform(value => value.toLowerCase());

export const addCartItemSchema = z.object({
  productId: id,
  variantId: id.nullable().optional(),
  quantity: z.coerce.number().int().safe().min(1).default(1),
});

export const updateCartItemSchema = z.object({
  productId: id,
  variantId: id.nullable().optional(),
  quantity: z.coerce.number().int().safe().min(1),
});

export const removeCartItemSchema = z.object({
  productId: id,
  variantId: id.nullable().optional(),
});

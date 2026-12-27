import { defineCommerceTables } from './schema.js';
export const { schema, categories, products, skus, balances, images, settings, carts, cartLines } =
  defineCommerceTables();

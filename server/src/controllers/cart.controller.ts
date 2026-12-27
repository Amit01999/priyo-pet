import type { Request, Response } from 'express';
import { asyncHandler } from '../middlewares/asyncHandler.js';
import { addCartItemSchema, updateCartItemSchema, removeCartItemSchema } from '../validators/cart.validators.js';
import * as cartService from '../services/cart.service.js';
import { Order } from '../models/Order.model.js';

export const getCart = asyncHandler(async (req: Request, res: Response) => {
  const customerId = req.customer!.sub;
  const [cart, active] = await Promise.all([
    cartService.getCartView(customerId), Order.exists({ customerId, checkoutInProgress: true }),
  ]);
  res.status(200).json({ success: true, data: { ...cart, hasPendingCheckout: !!active } });
});

export const addItem = asyncHandler(async (req: Request, res: Response) => {
  const input = addCartItemSchema.parse(req.body);
  const cart = await cartService.addItemToCart(req.customer!.sub, input.productId, input.variantId ?? null, input.quantity);
  res.status(200).json({ success: true, message: 'Added to cart', data: cart });
});

export const updateItem = asyncHandler(async (req: Request, res: Response) => {
  const input = updateCartItemSchema.parse(req.body);
  const cart = await cartService.updateCartItemQuantity(req.customer!.sub, input.productId, input.variantId ?? null, input.quantity);
  res.status(200).json({ success: true, message: 'Cart updated', data: cart });
});

export const removeItem = asyncHandler(async (req: Request, res: Response) => {
  const input = removeCartItemSchema.parse(req.body);
  const cart = await cartService.removeCartItem(req.customer!.sub, input.productId, input.variantId ?? null);
  res.status(200).json({ success: true, message: 'Item removed', data: cart });
});

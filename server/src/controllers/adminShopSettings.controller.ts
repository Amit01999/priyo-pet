import { z } from 'zod';
import type { Request, Response } from 'express';
import { asyncHandler } from '../middlewares/asyncHandler.js';
import * as shopSettingsService from '../services/shopSettings.service.js';
import { numberInput } from '../validators/primitives.js';

const updateSettingsSchema = z.object({
  deliveryChargeBdt: numberInput.pipe(z.number().min(0).max(Number.MAX_SAFE_INTEGER)),
}).strict();

export const getSettings = asyncHandler(async (_req: Request, res: Response) => {
  const settings = await shopSettingsService.getShopSettings();
  res.status(200).json({ success: true, data: settings });
});

export const updateSettings = asyncHandler(async (req: Request, res: Response) => {
  const input = updateSettingsSchema.parse(req.body);
  const settings = await shopSettingsService.updateShopSettings(input);
  res.status(200).json({ success: true, message: 'Settings updated', data: settings });
});

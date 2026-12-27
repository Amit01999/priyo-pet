import { z } from 'zod';
import { DAY_STATUS } from '../config/constants.js';
import { calendarDate, numberInput } from './primitives.js';

export const updateCampaignConfigSchema = z
  .object({
    maxSlotsPerDay: numberInput.pipe(z.number().int().min(1).max(1440)).optional(),
    slotDurationMinutes: numberInput.pipe(z.number().int().min(1).max(1440)).optional(),
    registrationOpensAt: z.string().datetime({ offset: true }).pipe(z.coerce.date()).optional(),
    registrationClosesAt: z.string().datetime({ offset: true }).pipe(z.coerce.date()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateCampaignConfigInput = z.infer<typeof updateCampaignConfigSchema>;

export const updateDayStatusSchema = z.object({
  date: calendarDate,
  status: z.enum(DAY_STATUS),
});
export type UpdateDayStatusInput = z.infer<typeof updateDayStatusSchema>;

export const slotsQuerySchema = z.object({
  date: calendarDate,
});

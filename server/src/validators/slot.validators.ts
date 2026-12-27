import { z } from 'zod';
import { calendarDate, numberInput } from './primitives.js';

export const blockSlotSchema = z.object({
  date: calendarDate,
  slotNumber: numberInput.pipe(z.number().int().min(1).max(1440)),
  reason: z.string().trim().max(500).optional().default(''),
});
export type BlockSlotInput = z.infer<typeof blockSlotSchema>;

export const unblockSlotSchema = z.object({
  date: calendarDate,
  slotNumber: numberInput.pipe(z.number().int().min(1).max(1440)),
});
export type UnblockSlotInput = z.infer<typeof unblockSlotSchema>;

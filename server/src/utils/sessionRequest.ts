import type { Request } from 'express';
import { z } from 'zod';

export const sessionRequest = z.object({
  sessionId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});

export function expectedSessionId(req: Request): string | undefined {
  return sessionRequest.parse(req.body ?? {}).sessionId;
}

export const logoutSchema = sessionRequest.extend({
  preserveCookie: z.boolean().default(false),
}).refine(input => !input.preserveCookie || input.sessionId, 'A session ID is required for a logout retry');

export function logoutRequest(req: Request) {
  return logoutSchema.parse(req.body ?? {});
}

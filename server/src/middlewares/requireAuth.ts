import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../services/auth.service.js';
import { Unauthorized } from '../errors/httpErrors.js';

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(Unauthorized('Missing access token'));
    return;
  }
  const token = header.slice('Bearer '.length);
  try {
    req.admin = await verifyAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

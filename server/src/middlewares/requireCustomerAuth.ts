import type { NextFunction, Request, Response } from 'express';
import { verifyCustomerAccessToken } from '../services/customerAuth.service.js';
import { Unauthorized } from '../errors/httpErrors.js';

export async function requireCustomerAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(Unauthorized('Missing access token'));
    return;
  }
  const token = header.slice('Bearer '.length);
  try {
    req.customer = await verifyCustomerAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

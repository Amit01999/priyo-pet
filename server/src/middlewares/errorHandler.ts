import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';
import { ERROR_CODES } from '../config/constants.js';
import { logger } from '../utils/logger.js';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errorCode: err.errorCode,
      ...(err.errors ? { errors: err.errors } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errorCode: ERROR_CODES.VALIDATION_ERROR,
      errors: err.flatten().fieldErrors,
    });
    return;
  }

  const failure = err as { name?: string; code?: number; type?: string } | null;
  if (failure?.code === 11000) {
    res.status(409).json({ success: false, message: 'A record with those details already exists', errorCode: ERROR_CODES.WORKFLOW_CONFLICT });
    return;
  }
  if (failure?.name === 'CastError' || failure?.name === 'ValidationError' || failure?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, message: 'Invalid request data', errorCode: ERROR_CODES.VALIDATION_ERROR });
    return;
  }
  if (failure?.type === 'entity.too.large') {
    res.status(413).json({ success: false, message: 'Request is too large', errorCode: ERROR_CODES.VALIDATION_ERROR });
    return;
  }

  logger.error('Unhandled error', {
    route: req.route?.path,
    name: failure?.name,
    code: failure?.code,
  });

  res.status(500).json({
    success: false,
    message: 'Something went wrong. Please try again.',
    errorCode: ERROR_CODES.INTERNAL_ERROR,
  });
}

import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { requestFailed } from '../error-reporting';
import { logger } from '../logger';
import { logSecurityEvent } from '../logger/security-events';
import { AppError, type ErrorDetail } from './app-error';

/** Unknown routes return the standard error shape. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('Route'));
};

/**
 * Converts every error to the spec §13 format:
 * { error: { code, message, details?, requestId } }
 * Unexpected errors are logged and never leak internals to the client.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError;

  if (err instanceof AppError) {
    appError = err;
  } else if (err instanceof ZodError) {
    const details: ErrorDetail[] = err.issues.map((i) => ({
      field: i.path.join('.') || undefined,
      issue: i.message,
    }));
    appError = new AppError('VALIDATION_ERROR', 'Please correct the highlighted fields.', details);
  } else if (isBodyParseError(err)) {
    appError = new AppError('VALIDATION_ERROR', 'Request body is not valid JSON.');
  } else {
    logger.error({ err, requestId: req.id }, 'Unhandled error');
    // Route pattern (never the raw URL with ids or link keys) and ids only.
    requestFailed(err, {
      tags: {
        requestId: String(req.id),
        route: req.route?.path ? `${req.baseUrl}${String(req.route.path)}` : undefined,
        tenantId: req.auth?.tenantId,
        userId: req.auth?.userId,
      },
      request: { method: req.method, url: req.originalUrl },
    });
    appError = new AppError('INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }

  // spec §20: authentication failures and permission denials feed security alerts.
  if (appError.code === 'UNAUTHENTICATED') logSecurityEvent(req, 'auth.failed');
  if (appError.code === 'FORBIDDEN') logSecurityEvent(req, 'auth.permission_denied');

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
      requestId: req.id,
    },
  });
};

function isBodyParseError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  );
}

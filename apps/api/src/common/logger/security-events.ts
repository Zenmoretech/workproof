import type { Request } from 'express';
import { countEvent } from '../metrics';
import { logger } from './index';

/**
 * Security-relevant events (spec §20 "metrics and alerts"): authentication
 * failures, permission denials and rate-limit hits. One consistent `event` name
 * per kind, so log-based alerts can count them per tenant or IP.
 */
export type SecurityEvent =
  | 'auth.failed'
  | 'auth.permission_denied'
  | 'rate_limit.exceeded'
  | 'csrf.rejected'
  | 'webhook.signature_invalid'
  | 'idempotency.key_reused'
  | 'auth.account_locked';

export function logSecurityEvent(
  req: Request,
  event: SecurityEvent,
  extra: Record<string, unknown> = {},
) {
  countEvent('workproof_security_events_total', { event });
  logger.warn(
    {
      event,
      requestId: req.id,
      tenantId: req.auth?.tenantId,
      actorId: req.auth?.userId,
      ip: req.ip,
      method: req.method,
      path: req.path,
      ...extra,
    },
    event,
  );
}

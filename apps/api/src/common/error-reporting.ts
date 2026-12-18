import { createErrorReporter, type ErrorContext } from '@workproof/shared';
import { env } from '../config/env';
import { logger } from './logger';
import { countEvent } from './metrics';

/**
 * Error reporting for the API and the background worker (spec §11, §20).
 * With SENTRY_DSN set, unexpected errors go to Sentry (or a compatible service)
 * as well as the logs; without it they are only logged. Every error is also
 * counted on GET /metrics so alerts can fire either way.
 */
const reporter = env.SENTRY_DSN
  ? createErrorReporter({
      dsn: env.SENTRY_DSN,
      environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
      release: env.SENTRY_RELEASE,
      platform: 'node',
    })
  : null;

if (env.SENTRY_DSN && !reporter)
  logger.warn('SENTRY_DSN is not a valid DSN; errors are only logged');

/** Sends one error to the reporting service, if configured. Never throws. */
export function reportError(err: unknown, ctx: ErrorContext = {}) {
  if (!reporter) return;
  void reporter.capture(err, ctx);
}

/** An unexpected error while answering a request (the caller has already logged it). */
export function requestFailed(err: unknown, ctx: ErrorContext) {
  countEvent('workproof_errors_total', { source: 'request' });
  reportError(err, ctx);
}

/**
 * A timed background task failed (sweeps, automation, retention). Logs it with
 * the same message as before, counts it and reports it.
 */
export function taskFailed(
  task: string,
  err: unknown,
  extra: Record<string, string | undefined> = {},
  message = `${task} failed`,
) {
  logger.error({ err: (err as Error)?.message ?? String(err), task, ...extra }, message);
  countEvent('workproof_errors_total', { source: 'task' });
  countEvent('workproof_background_task_failures_total', { task });
  reportError(err, { tags: { task, ...extra } });
}

/**
 * Errors nothing else caught (including unhandled promise rejections). The
 * process still stops, as Node does by default, so the host restarts it; with
 * reporting on, it first waits up to two seconds for the report to be sent.
 */
export function watchProcessErrors() {
  if (!reporter) return;
  process.on('uncaughtException', (err, origin) => {
    logger.fatal({ err, origin }, 'Uncaught error; stopping');
    void reporter
      .capture(err, { level: 'fatal', tags: { area: origin } })
      .finally(() => process.exit(1));
    setTimeout(() => process.exit(1), 2_000).unref();
  });
}

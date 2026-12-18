import { createErrorReporter, type ErrorContext } from '@workproof/shared';

/**
 * Error reporting for the website (spec §11, §20): page crashes in the browser
 * and server rendering errors go to Sentry (or a compatible service) when
 * NEXT_PUBLIC_SENTRY_DSN is set at build time. A browser DSN is public by
 * design: it can only send reports. Messages are masked (e-mail addresses,
 * phone numbers, tokens) and only the path, never the query, is sent.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
const reporter = dsn
  ? createErrorReporter({
      dsn,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
      release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
      platform: typeof window === 'undefined' ? 'node' : 'javascript',
      maxPerMinute: 10,
    })
  : null;

export const errorReportingEnabled = reporter !== null;

export function reportError(err: unknown, ctx: ErrorContext = {}) {
  if (!reporter) return;
  void reporter.capture(err, { ...ctx, tags: { app: 'web', ...ctx.tags } });
}

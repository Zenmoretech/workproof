import { pino } from 'pino';
import { env } from '../../config/env';

/**
 * Structured JSON logs (spec §20): timestamp, level, service, environment, and on
 * request logs the request id, tenant id and actor id (see app.ts customProps).
 *
 * Never logged (spec §20): passwords, tokens, cookies, payment credentials.
 * Emails and phone numbers are masked with maskEmail/maskPhone where needed.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.cardNumber',
  '*.cvv',
  '*.signature',
];

/**
 * Hides secrets carried in a URL: long token-like path segments (40+ URL-safe
 * characters; ids are 36) and the values of token-like query parameters.
 */
export function maskUrlTokens(url: string | undefined) {
  if (!url) return url;
  return url
    .replace(/[A-Za-z0-9_-]{40,}/g, '[token]')
    .replace(/([?&](?:token|code|key|signature)=)[^&#]*/gi, '$1[redacted]');
}

/** "worker" in the background worker process (dist/worker.js), so its logs can be told apart. */
const service = /worker\.[jt]s$/.test(process.argv[1] ?? '') ? 'worker' : 'api';

export const logger = pino({
  level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: { service, env: env.APP_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});

/** "nimal.perera@example.com" -> "n***@example.com" */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** "+94 77 123 4567" -> "***4567" (last 4 digits are enough to tell numbers apart). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length <= 4 ? '***' : `***${digits.slice(-4)}`;
}

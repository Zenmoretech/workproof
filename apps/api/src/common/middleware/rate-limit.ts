import type { Request, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { AppError } from '../errors/app-error';
import { logSecurityEvent } from '../logger/security-events';

/** Counts hits per key within a fixed window. */
export interface RateLimitStore {
  /** Adds one hit and returns the count in the current window and ms until it resets. */
  hit(key: string, windowMs: number): Promise<{ count: number; resetMs: number }>;
}

/** Single-process store for development and tests. Use RedisStore when running more than one API instance. */
export class MemoryStore implements RateLimitStore {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, windowMs: number) {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      w = { count: 0, resetAt: now + windowMs };
      this.windows.set(key, w);
    }
    w.count += 1;
    if (this.windows.size > 10_000) this.sweep(now);
    return { count: w.count, resetMs: w.resetAt - now };
  }

  private sweep(now: number) {
    for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
  }
}

/** Shared store, so limits hold across horizontally scaled API instances (spec §18). */
export class RedisStore implements RateLimitStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'rl:',
  ) {}

  async hit(key: string, windowMs: number) {
    const k = this.prefix + key;
    const [[, count], [, ttl]] = (await this.redis.multi().incr(k).pttl(k).exec()) as [
      [null, number],
      [null, number],
    ];
    if (ttl < 0) {
      await this.redis.pexpire(k, windowMs);
      return { count, resetMs: windowMs };
    }
    return { count, resetMs: ttl };
  }
}

export interface RateLimitOptions {
  /** Name used in the key and in logs, e.g. "login". */
  name: string;
  max: number;
  windowMs: number;
  /** What to count per. Defaults to the client IP. */
  key?: (req: Request) => string;
  store: RateLimitStore;
}

/**
 * Rate limit (spec §19): login, password reset, upload URL and public
 * customer-link endpoints. Over the limit returns 429 RATE_LIMITED with
 * Retry-After, and logs a security event for alerting (spec §20).
 */
export function rateLimit(opts: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    try {
      const who = opts.key?.(req) ?? req.ip ?? 'unknown';
      const { count, resetMs } = await opts.store.hit(`${opts.name}:${who}`, opts.windowMs);
      const remaining = Math.max(0, opts.max - count);
      res.setHeader('RateLimit-Limit', String(opts.max));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(Math.ceil(resetMs / 1000)));
      if (count > opts.max) {
        res.setHeader('Retry-After', String(Math.ceil(resetMs / 1000)));
        logSecurityEvent(req, 'rate_limit.exceeded', { limiter: opts.name });
        throw new AppError('RATE_LIMITED', 'Too many attempts. Please wait and try again.');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Limits for the sensitive endpoints named in spec §19. Tune after the pilot. */
export const RATE_LIMITS = {
  login: { max: 10, windowMs: 15 * 60_000 },
  passwordReset: { max: 5, windowMs: 60 * 60_000 },
  uploadUrl: { max: 120, windowMs: 60_000 },
  publicLink: { max: 30, windowMs: 60_000 },
  /** AI calls cost the company money: per person. */
  ai: { max: 60, windowMs: 60 * 60_000 },
} as const satisfies Record<string, { max: number; windowMs: number }>;

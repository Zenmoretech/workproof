import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * Which environment this is (spec §11 environment separation). Separate from
   * NODE_ENV: staging runs production builds but must never hold real customer data.
   */
  APP_ENV: z.enum(['local', 'development', 'staging', 'production']).default('local'),
  /** Port to listen on. Hosts that assign one in PORT (Railway, Render, Heroku) need nothing set. */
  API_PORT: z.coerce.number().int().positive().default(4000),
  /**
   * How many proxies sit in front of the API and add the client's address to
   * X-Forwarded-For. 1 behind one load balancer; 2 when the website's host forwards
   * /api/v1 to the API's host (e.g. Vercel in front of Railway), so rate limits and
   * sign-in records see the visitor's address, not the website server's.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  /**
   * Where evidence files are kept (spec §15): "s3" (any S3-compatible private bucket,
   * required in staging and production) or "local" (a folder on this machine, for
   * development and tests only). Either way files are reached only through short-lived
   * signed links.
   */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Folder for the local driver. */
  STORAGE_DIR: z.string().default('.storage'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('workproof-evidence'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  /**
   * How emails go out: "smtp" (SMTP_URL, Mailpit locally), "log" (printed to the
   * API log, for running without a mail server) or "memory" (kept for tests).
   */
  EMAIL_TRANSPORT: z.enum(['smtp', 'log', 'memory']).default('log'),
  EMAIL_FROM: z.string().default('WorkProof <no-reply@workproof.local>'),
  /** Rate-limit counters: "memory" for one instance, "redis" when running several. */
  RATE_LIMIT_STORE: z.enum(['memory', 'redis']).default('memory'),
  /** Multiplies every rate limit. Tests raise it; production leaves it at 1. */
  RATE_LIMIT_SCALE: z.coerce.number().min(1).max(10_000).default(1),
  /** Check new passwords against known breaches (Have I Been Pwned, k-anonymity). */
  BREACHED_PASSWORD_CHECK: z.enum(['off', 'hibp']).default('off'),
  /** Current Terms of Service / Privacy Policy versions users accept at sign-up. */
  TERMS_VERSION: z.string().default('2026-11-01'),
  PRIVACY_VERSION: z.string().default('2026-11-01'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  OPENAI_API_KEY: z.string().optional(),
  /** "openai" calls the real service with the company's own key; "mock" is for development and tests. */
  AI_PROVIDER: z.enum(['openai', 'mock']).default('openai'),
  /**
   * Virus scanning of uploaded evidence (spec §19): a ClamAV daemon (clamd).
   * Unset: files are stored and marked "not scanned".
   */
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65_535).default(3310),
  /**
   * Bearer token for GET /metrics (Prometheus text: request counts and timings,
   * spec §20). Unset: the endpoint does not exist.
   */
  METRICS_TOKEN: z.string().min(16).optional(),
  /**
   * Error reporting (spec §11, §20) to Sentry or a Sentry-compatible service
   * (e.g. GlitchTip). Unset: errors are only logged.
   */
  SENTRY_DSN: z.union([z.string().url(), z.literal('')]).optional(),
  /** Shown on each report; defaults to NODE_ENV. */
  SENTRY_ENVIRONMENT: z.string().optional(),
  /** The deployed version (e.g. the git commit), shown on each report. */
  SENTRY_RELEASE: z.string().optional(),
  /**
   * Phone and browser alerts (spec §17) with Web Push. "webpush" needs a VAPID key
   * pair (npx web-push generate-vapid-keys); "log" only logs and hides the option;
   * "memory" is for tests.
   */
  PUSH_TRANSPORT: z.enum(['webpush', 'log', 'memory']).default('log'),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** Who the push services can contact about these alerts: mailto: or https: address. */
  VAPID_SUBJECT: z.string().default('mailto:support@workproof.local'),
  /** Extra push service hosts to accept (comma-separated). Tests and private push servers only. */
  PUSH_EXTRA_HOSTS: z.string().optional(),
  /**
   * Timed background work in this process: overdue sweeps, delivery retries, automation
   * rules and retention. With several API servers, leave it on in exactly one; turn it off
   * on every API server when the separate worker (dist/worker.js) runs it.
   */
  BACKGROUND_TASKS: z.enum(['on', 'off']).default('on'),
  /** The separate worker (dist/worker.js): port for GET /health and /metrics. Unset: no port. */
  WORKER_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Parse once at startup and fail fast with a readable message. */
function loadEnv(): Env {
  // Hosting dashboards often save a left-blank setting as "": treat it as not set,
  // so defaults apply and optional settings stay optional.
  const given = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ''),
  );
  const parsed = envSchema.safeParse({
    ...given,
    API_PORT: given.API_PORT ?? given.PORT,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${issues.join('\n')}`);
  }
  const data = parsed.data;
  // spec §14 breached-password controls: on by default in staging and production.
  if (!process.env.BREACHED_PASSWORD_CHECK && ['staging', 'production'].includes(data.APP_ENV)) {
    data.BREACHED_PASSWORD_CHECK = 'hibp';
  }
  if (data.AI_PROVIDER === 'mock' && ['staging', 'production'].includes(data.APP_ENV)) {
    throw new Error(
      'Invalid environment variables:\n  - AI_PROVIDER: mock is for development only',
    );
  }
  if (data.STORAGE_DRIVER === 'local' && ['staging', 'production'].includes(data.APP_ENV)) {
    throw new Error(
      'Invalid environment variables:\n  - STORAGE_DRIVER: use s3 outside local development',
    );
  }
  return data;
}

export const env = loadEnv();

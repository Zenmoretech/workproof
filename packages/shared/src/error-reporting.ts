/**
 * Error reporting (spec §11 "Sentry + metrics/logging stack", §20).
 *
 * A small client for the Sentry event API. It also works with services that
 * accept the same API, such as GlitchTip. It runs in Node and in the browser
 * and needs no extra packages. It is used only when a DSN is configured.
 *
 * What is sent: the error type, a masked message, the stack (file, function,
 * line), the environment and release, plus the tags the caller gives (request
 * id, route pattern, tenant id). Never: request bodies, cookies, headers,
 * tokens, or e-mail addresses and phone numbers (masked in the message).
 */

export interface ErrorReporterOptions {
  /** Sentry DSN, e.g. https://<key>@o123.ingest.sentry.io/456 */
  dsn: string;
  environment?: string;
  release?: string;
  /** "node" for servers, "javascript" for browsers. */
  platform?: 'node' | 'javascript';
  /** Reports beyond this many per minute are dropped, so an error loop cannot flood the service. */
  maxPerMinute?: number;
  /** For tests. Defaults to the global fetch. */
  send?: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => Promise<unknown>;
}

export interface ErrorContext {
  /** Short searchable values: requestId, route, tenantId, task, area. */
  tags?: Record<string, string | undefined | null>;
  /** Method and path only. Query strings are dropped. */
  request?: { method?: string; url?: string };
  level?: 'fatal' | 'error' | 'warning';
}

interface Dsn {
  publicKey: string;
  projectId: string;
  /** Envelope endpoint with the key in the query, so browsers send it without a preflight. */
  url: string;
}

interface StackFrame {
  filename: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
}

export interface ErrorEvent {
  event_id: string;
  timestamp: number;
  platform: string;
  level: string;
  environment?: string;
  release?: string;
  tags: Record<string, string>;
  request?: { method?: string; url?: string };
  exception: {
    values: { type: string; value: string; stacktrace?: { frames: StackFrame[] } }[];
  };
}

/** Reads a DSN. Returns null when it is not a valid DSN. */
export function parseDsn(dsn: string): Dsn | null {
  let u: URL;
  try {
    u = new URL(dsn);
  } catch {
    return null;
  }
  const parts = u.pathname.split('/').filter(Boolean);
  const projectId = parts.pop();
  if (!u.username || !projectId || !/^\d+$/.test(projectId)) return null;
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const prefix = parts.length ? `/${parts.join('/')}` : '';
  const key = encodeURIComponent(u.username);
  return {
    publicKey: u.username,
    projectId,
    url: `${u.protocol}//${u.host}${prefix}/api/${projectId}/envelope/?sentry_key=${key}&sentry_version=7`,
  };
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Seven or more digits, optionally with spaces, dashes or a leading +; not part of a longer word or id.
const PHONE = /(?<![\w-])\+?\d[\d\s-]{6,}\d(?![\w-])/g;
// Long random-looking strings: tokens, signed-link keys, secrets. Record ids (UUIDs) are kept.
const TOKEN = /(?<![\w-])[A-Za-z0-9_-]{32,}(?![\w-])/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Removes personal data and secrets from free text before it leaves the server or browser. */
export function maskForReport(text: string): string {
  return text
    .slice(0, 4000)
    .replace(EMAIL, '[email]')
    .replace(TOKEN, (m) => (UUID.test(m) ? m : '[token]'))
    .replace(PHONE, '[number]')
    .slice(0, 1000);
}

/** Path only, with ids and link keys masked, so reports never carry query strings or tokens. */
function maskPath(url: string | undefined) {
  if (!url) return undefined;
  const path = url.split('?')[0]!.split('#')[0]!;
  return maskForReport(path);
}

const CHROME_FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
const GECKO_FRAME = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

/** Turns an Error's stack into frames, oldest call first (the order Sentry expects). */
export function parseStack(stack: string | undefined): StackFrame[] {
  if (!stack) return [];
  const frames: StackFrame[] = [];
  for (const line of stack.split('\n')) {
    const m = CHROME_FRAME.exec(line) ?? GECKO_FRAME.exec(line);
    if (!m) continue;
    const filename = m[2]!;
    frames.push({
      filename,
      ...(m[1] ? { function: m[1] } : {}),
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !/node_modules|^node:|^internal\//.test(filename),
    });
  }
  return frames.slice(0, 50).reverse();
}

function randomId() {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  let id = '';
  for (let i = 0; i < 32; i++) id += Math.floor(Math.random() * 16).toString(16);
  return id;
}

export function buildErrorEvent(
  err: unknown,
  ctx: ErrorContext = {},
  opts: Pick<ErrorReporterOptions, 'environment' | 'release' | 'platform'> = {},
): ErrorEvent {
  const error =
    err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Non-error thrown');
  const tags: Record<string, string> = {};
  // Tags are chosen by our own code (ids, route patterns), so they are only shortened.
  for (const [k, v] of Object.entries(ctx.tags ?? {})) if (v) tags[k] = String(v).slice(0, 200);
  const frames = parseStack(error.stack);
  return {
    event_id: randomId(),
    timestamp: Date.now() / 1000,
    platform: opts.platform ?? 'node',
    level: ctx.level ?? 'error',
    ...(opts.environment ? { environment: opts.environment } : {}),
    ...(opts.release ? { release: opts.release } : {}),
    tags,
    ...(ctx.request
      ? { request: { method: ctx.request.method, url: maskPath(ctx.request.url) } }
      : {}),
    exception: {
      values: [
        {
          type: error.name || 'Error',
          value: maskForReport(error.message || ''),
          ...(frames.length ? { stacktrace: { frames } } : {}),
        },
      ],
    },
  };
}

export interface ErrorReporter {
  /** Sends the error. Resolves to false when it was dropped or could not be sent; never throws. */
  capture(err: unknown, ctx?: ErrorContext): Promise<boolean>;
}

/** Returns null when the DSN is missing or not valid, so callers can skip reporting. */
export function createErrorReporter(opts: ErrorReporterOptions): ErrorReporter | null {
  const dsn = parseDsn(opts.dsn);
  if (!dsn) return null;
  const send = opts.send ?? ((url, init) => fetch(url, { ...init, keepalive: true }));
  const max = opts.maxPerMinute ?? 30;
  let windowStart = 0;
  let sentInWindow = 0;

  return {
    async capture(err, ctx) {
      try {
        const now = Date.now();
        if (now - windowStart > 60_000) {
          windowStart = now;
          sentInWindow = 0;
        }
        if (sentInWindow >= max) return false;
        sentInWindow++;
        const event = buildErrorEvent(err, ctx, opts);
        const body = [
          JSON.stringify({ event_id: event.event_id, sent_at: new Date(now).toISOString() }),
          JSON.stringify({ type: 'event' }),
          JSON.stringify(event),
        ].join('\n');
        // text/plain keeps browser requests "simple" (no CORS preflight).
        await send(dsn.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body,
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}

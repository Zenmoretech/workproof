import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Operational metrics (spec §20 "monitor API latency, error rate, queue
 * health"). Counts and timings per route are kept in memory and read by a
 * monitoring system (Prometheus or compatible) from GET /metrics with a bearer
 * token. No company, person or request data is recorded: only the route
 * pattern, method and status class.
 */
const BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

interface Series {
  count: number;
  sum: number;
  buckets: number[];
}
const requests = new Map<string, Series>();
const started = Date.now();

/**
 * Event counters for alerts (spec §20): errors, failed background tasks and
 * security events (failed sign-ins, permission denials, rate limits). Labels
 * are fixed names chosen in code, never user data.
 */
const COUNTERS = {
  workproof_errors_total: 'Unexpected errors, by where they happened.',
  workproof_background_task_failures_total: 'Failed runs of timed background work, by task.',
  workproof_security_events_total:
    'Security events: failed sign-ins, permission denials, rate limits.',
} as const;
type CounterName = keyof typeof COUNTERS;
const counters = new Map<CounterName, Map<string, number>>();

export function countEvent(name: CounterName, labels: Record<string, string>) {
  const key = Object.entries(labels)
    .map(([k, v]) => `${k}="${v.replace(/["\\\n]/g, '')}"`)
    .join(',');
  let series = counters.get(name);
  if (!series) counters.set(name, (series = new Map()));
  series.set(key, (series.get(key) ?? 0) + 1);
}

/** Extra gauges read at scrape time, e.g. queue depth from the database. */
export type GaugeReader = () => Promise<{ name: string; help: string; value: number }[]>;

function labelsOf(req: Request, res: Response) {
  // The matched route pattern (e.g. /api/v1/jobs/:id), never the raw URL with ids.
  const route = req.route?.path ? `${req.baseUrl}${String(req.route.path)}` : 'unmatched';
  return `method="${req.method}",route="${route.replace(/"/g, '')}",status="${Math.floor(res.statusCode / 100)}xx"`;
}

export const recordMetrics: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const key = labelsOf(req, res);
    let s = requests.get(key);
    if (!s) {
      s = { count: 0, sum: 0, buckets: BUCKETS.map(() => 0) };
      requests.set(key, s);
    }
    s.count++;
    s.sum += seconds;
    BUCKETS.forEach((b, i) => {
      if (seconds <= b) s.buckets[i]!++;
    });
  });
  next();
};

export function metricsText(gauges: { name: string; help: string; value: number }[] = []) {
  const lines = [
    '# HELP workproof_http_requests_total HTTP requests by route, method and status class.',
    '# TYPE workproof_http_requests_total counter',
  ];
  for (const [k, s] of requests) lines.push(`workproof_http_requests_total{${k}} ${s.count}`);
  lines.push(
    '# HELP workproof_http_request_duration_seconds Time to answer HTTP requests.',
    '# TYPE workproof_http_request_duration_seconds histogram',
  );
  for (const [k, s] of requests) {
    BUCKETS.forEach((b, i) =>
      lines.push(`workproof_http_request_duration_seconds_bucket{${k},le="${b}"} ${s.buckets[i]}`),
    );
    lines.push(`workproof_http_request_duration_seconds_bucket{${k},le="+Inf"} ${s.count}`);
    lines.push(`workproof_http_request_duration_seconds_sum{${k}} ${s.sum.toFixed(6)}`);
    lines.push(`workproof_http_request_duration_seconds_count{${k}} ${s.count}`);
  }
  for (const [name, help] of Object.entries(COUNTERS) as [CounterName, string][]) {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} counter`);
    for (const [k, v] of counters.get(name) ?? []) lines.push(`${name}{${k}} ${v}`);
  }
  for (const g of gauges)
    lines.push(`# HELP ${g.name} ${g.help}`, `# TYPE ${g.name} gauge`, `${g.name} ${g.value}`);
  const mem = process.memoryUsage();
  lines.push(
    '# TYPE workproof_process_uptime_seconds gauge',
    `workproof_process_uptime_seconds ${Math.round((Date.now() - started) / 1000)}`,
    '# TYPE workproof_process_heap_used_bytes gauge',
    `workproof_process_heap_used_bytes ${mem.heapUsed}`,
    '# TYPE workproof_process_rss_bytes gauge',
    `workproof_process_rss_bytes ${mem.rss}`,
  );
  return `${lines.join('\n')}\n`;
}

/**
 * The metrics text for a request carrying `Authorization: Bearer <token>`, or
 * null when the header is missing or wrong. Used by the API and the worker.
 */
export async function metricsFor(
  token: string,
  authorization: string | undefined,
  readGauges?: GaugeReader,
): Promise<string | null> {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(authorization ?? '');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  // A database hiccup must not hide the other metrics.
  const gauges = readGauges ? await readGauges().catch(() => []) : [];
  return metricsText(gauges);
}

/** GET /metrics, only with `Authorization: Bearer <METRICS_TOKEN>`. */
export function metricsEndpoint(token: string, readGauges?: GaugeReader) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const body = await metricsFor(token, req.get('authorization'), readGauges);
    if (body === null) return next();
    res.type('text/plain; version=0.0.4').send(body);
  };
}

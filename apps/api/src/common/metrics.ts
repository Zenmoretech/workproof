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

export function metricsText() {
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

/** GET /metrics, only with `Authorization: Bearer <METRICS_TOKEN>`. */
export function metricsEndpoint(token: string) {
  const expected = Buffer.from(`Bearer ${token}`);
  return (req: Request, res: Response, next: NextFunction) => {
    const given = Buffer.from(req.get('authorization') ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return next();
    res.type('text/plain; version=0.0.4').send(metricsText());
  };
}

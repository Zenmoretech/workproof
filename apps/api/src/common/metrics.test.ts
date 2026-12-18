import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { countEvent, metricsEndpoint, metricsFor, metricsText, recordMetrics } from './metrics';

const app = express();
app.use(recordMetrics);
app.get('/metrics', metricsEndpoint('a-long-enough-test-token'));
app.get('/things/:id', (_req, res) => res.json({ ok: true }));
app.use((_req, res) => res.status(404).end());

describe('metrics (spec §20)', () => {
  it('counts requests by route pattern, never by the raw URL', async () => {
    await request(app).get('/things/123e4567-e89b-12d3-a456-426614174000');
    await request(app).get('/things/another');
    const res = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer a-long-enough-test-token');
    expect(res.status).toBe(200);
    expect(res.text).toContain(
      'workproof_http_requests_total{method="GET",route="/things/:id",status="2xx"} 2',
    );
    expect(res.text).not.toContain('123e4567');
    expect(res.text).toContain('workproof_http_request_duration_seconds_bucket');
  });

  it('is hidden without the right token', async () => {
    expect((await request(app).get('/metrics')).status).toBe(404);
    expect(
      (await request(app).get('/metrics').set('Authorization', 'Bearer wrong-token-wrong-token'))
        .status,
    ).toBe(404);
  });
});

describe('alert counters and queue gauges (spec §20)', () => {
  it('counts events by fixed labels and shows database gauges', async () => {
    countEvent('workproof_security_events_total', { event: 'auth.failed' });
    countEvent('workproof_security_events_total', { event: 'auth.failed' });
    countEvent('workproof_background_task_failures_total', { task: 'retention' });
    const text = await metricsFor(
      'a-long-enough-test-token',
      'Bearer a-long-enough-test-token',
      async () => [{ name: 'workproof_outbox_pending', help: 'Waiting.', value: 7 }],
    );
    expect(text).toContain('workproof_security_events_total{event="auth.failed"} 2');
    expect(text).toContain('workproof_background_task_failures_total{task="retention"} 1');
    expect(text).toContain('# TYPE workproof_outbox_pending gauge\nworkproof_outbox_pending 7');
  });

  it('still answers when the gauges cannot be read, and refuses a wrong token', async () => {
    const text = await metricsFor(
      'a-long-enough-test-token',
      'Bearer a-long-enough-test-token',
      () => Promise.reject(new Error('database down')),
    );
    expect(text).toContain('workproof_process_uptime_seconds');
    expect(await metricsFor('a-long-enough-test-token', 'Bearer nope', async () => [])).toBeNull();
  });

  it('counts unexpected request errors', async () => {
    const { errorHandler } = await import('./errors/error-handler');
    const failing = express();
    failing.get('/boom', () => {
      throw new Error('boom');
    });
    failing.use(errorHandler);
    const res = await request(failing).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.message).not.toContain('boom');
    expect(metricsText()).toMatch(/workproof_errors_total\{source="request"\} [1-9]/);
  });
});

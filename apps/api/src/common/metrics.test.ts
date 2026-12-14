import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { metricsEndpoint, recordMetrics } from './metrics';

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

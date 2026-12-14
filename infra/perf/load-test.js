/**
 * Load test for the pilot targets (spec §21): sign in once per virtual user, then
 * read the pages people use most. Run with k6 (https://k6.io) against a staging copy,
 * never production:
 *
 *   k6 run -e BASE_URL=https://staging.example.com -e EMAIL=owner@example.com \
 *     -e PASSWORD='...' infra/perf/load-test.js
 *
 * BASE_URL is the web address (the API is reached through /api/v1 on the same origin).
 * Thresholds fail the run when 95% of requests take longer than 800 ms or more than
 * 1% fail.
 */
/* global __ENV, __ITER */
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE}/api/v1`;

export const options = {
  scenarios: {
    office: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '1m', target: Number(__ENV.VUS || 25) },
        { duration: '3m', target: Number(__ENV.VUS || 25) },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800'],
  },
};

const json = { headers: { 'Content-Type': 'application/json', Origin: BASE } };

export function setup() {
  if (!__ENV.EMAIL || !__ENV.PASSWORD) throw new Error('Set EMAIL and PASSWORD.');
}

export default function () {
  // One sign-in per virtual user; k6 keeps the session cookie per VU.
  if (__ITER === 0) {
    const login = http.post(
      `${API}/auth/login`,
      JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
      json,
    );
    check(login, { 'signed in': (r) => r.status === 200 });
  }

  const from = new Date();
  const to = new Date(from.getTime() + 7 * 86_400_000);
  const reads = [
    '/auth/me',
    '/reports/overview',
    '/jobs?limit=25',
    `/scheduling/calendar?from=${from.toISOString()}&to=${to.toISOString()}`,
    '/customers?limit=25',
    '/notifications/unread-count',
  ];
  for (const path of reads) {
    const res = http.get(`${API}${path}`, { tags: { name: path.split('?')[0] } });
    check(res, { [`${path.split('?')[0]} ok`]: (r) => r.status === 200 });
  }
  sleep(1);
}

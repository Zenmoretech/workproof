#!/usr/bin/env node
/* eslint-disable no-console -- a command-line report */
/**
 * Load test with nothing to install (Node 22): the same office reads as
 * load-test.js (k6), plus a write mix, with p50/p95/p99 per endpoint. Run it
 * against a staging copy or a local stack, never production:
 *
 *   node infra/perf/load-test.mjs --base http://localhost:4000 \
 *     --email owner@demo.workproof.local --password demo-password-123 \
 *     --users 25 --seconds 120
 *
 * --base is the site (or the API) address; requests go to <base>/api/v1. When it is
 * the API itself, add --origin <the site address> so writes pass the CSRF check.
 * One sign-in is shared by all simulated users, so the login rate limit is not hit.
 * Exits 1 when 95% of requests take longer than --p95 ms (default 800) or more
 * than 1% fail (spec §21 pilot targets).
 */

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/\s+(?=--)/)
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.replace(/^--/, '').split(/\s+/);
      return [k, v.join(' ')];
    }),
);
const BASE = (args.base || process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
// Writes must come from the site's own address (CSRF check). Pointing at the API
// directly? Pass --origin with the site address (APP_URL).
const ORIGIN = (args.origin || BASE).replace(/\/$/, '');
const USERS = Number(args.users || 25);
const SECONDS = Number(args.seconds || 60);
const P95_LIMIT = Number(args.p95 || 800);
const WRITES = args.writes !== 'off';
const email = args.email || process.env.EMAIL;
const password = args.password || process.env.PASSWORD;
if (!email || !password) {
  console.error('Give --email and --password (a staging or local account).');
  process.exit(2);
}

/** Times per endpoint name, and failures. */
const stats = new Map();
function record(name, ms, ok) {
  const s = stats.get(name) ?? { times: [], failed: 0 };
  s.times.push(ms);
  if (!ok) s.failed += 1;
  stats.set(name, s);
}

let cookie = '';
async function call(name, method, path, body) {
  const started = performance.now();
  let ok = false;
  let json = null;
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Cookie: cookie,
        Origin: ORIGIN,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    json = await res.json().catch(() => null);
    ok = res.ok;
    if (!ok && process.env.DEBUG) console.error(name, res.status, JSON.stringify(json));
  } catch (err) {
    if (process.env.DEBUG) console.error(name, err.message);
  }
  record(name, performance.now() - started, ok);
  return json?.data ?? null;
}

async function signIn() {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Sign-in failed: ${res.status} ${await res.text()}`);
  cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

const day = (d) => d.toISOString().slice(0, 10);

async function oneUser(until, customerId) {
  const from = new Date();
  const to = new Date(from.getTime() + 7 * 86_400_000);
  while (performance.now() < until) {
    await call('auth/me', 'GET', '/auth/me');
    await call('reports/overview', 'GET', '/reports/overview');
    await call('jobs list', 'GET', '/jobs?limit=25');
    await call(
      'calendar week',
      'GET',
      `/scheduling/calendar?from=${from.toISOString()}&to=${to.toISOString()}`,
    );
    await call('customers list', 'GET', '/customers?limit=25');
    await call('unread count', 'GET', '/notifications/unread-count');
    await call('invoices list', 'GET', '/invoices?limit=25');
    if (WRITES && customerId && Math.random() < 0.2) {
      // A new unscheduled job, then a note on it: the most common office writes.
      const job = await call('job create', 'POST', '/jobs', {
        customerId,
        title: `Load test ${Math.random().toString(36).slice(2, 8)}`,
      });
      if (job?.id) {
        await call('job comment', 'POST', `/jobs/${job.id}/comments`, {
          body: 'Checked by the load test.',
        });
      }
    }
    // People read, then think.
    await new Promise((r) => setTimeout(r, 500 + Math.random() * 1000));
  }
}

const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function main() {
  await signIn();
  let customerId = null;
  if (WRITES) {
    const c = await call('customer create', 'POST', '/customers', {
      customerType: 'BUSINESS',
      name: `Load test ${day(new Date())}`,
    });
    customerId = c?.id ?? null;
  }
  console.log(`Running ${USERS} users for ${SECONDS}s against ${API} ...`);
  const until = performance.now() + SECONDS * 1000;
  const started = performance.now();
  // Ramp up over the first 10% of the run.
  await Promise.all(
    Array.from({ length: USERS }, (_, i) =>
      new Promise((r) => setTimeout(r, ((SECONDS * 100) / USERS) * i)).then(() =>
        oneUser(until, customerId),
      ),
    ),
  );
  const elapsed = (performance.now() - started) / 1000;

  let all = [];
  let failed = 0;
  const rows = [];
  for (const [name, s] of [...stats].sort()) {
    const sorted = [...s.times].sort((a, b) => a - b);
    all = all.concat(sorted);
    failed += s.failed;
    rows.push({
      endpoint: name,
      requests: sorted.length,
      failed: s.failed,
      p50: Math.round(pct(sorted, 50)),
      p95: Math.round(pct(sorted, 95)),
      p99: Math.round(pct(sorted, 99)),
    });
  }
  all.sort((a, b) => a - b);
  console.table(rows);
  const p95 = Math.round(pct(all, 95));
  const failRate = all.length ? failed / all.length : 1;
  console.log(
    `Total ${all.length} requests in ${elapsed.toFixed(0)}s (${(all.length / elapsed).toFixed(1)}/s); ` +
      `p95 ${p95} ms; failed ${(failRate * 100).toFixed(2)}%`,
  );
  const pass = p95 <= P95_LIMIT && failRate <= 0.01;
  console.log(pass ? 'PASS' : `FAIL (targets: p95 <= ${P95_LIMIT} ms, failures <= 1%)`);
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});

# Load testing

Spec §21 pilot targets: 95% of requests answered within **800 ms**, at most **1%**
failing, with the pilot's expected office load (about 25 people working at once).

Two scripts with the same office journey (sign in once, then: who am I, overview
report, job list, calendar week, customer list, invoice list, unread count; one
user in five also creates a job and adds a note):

- `infra/perf/load-test.mjs`: plain Node 22, nothing to install. Per-endpoint p50/p95/p99.
- `infra/perf/load-test.js`: the same reads for k6, if the team prefers it.

Never run either against production. Use staging with a test company.

```bash
# Through the site (what users do):
node infra/perf/load-test.mjs --base https://staging.example.com \
  --email loadtest@example.com --password '...' --users 25 --seconds 300
# Straight at the API (add --origin, or writes are blocked by the CSRF check):
node infra/perf/load-test.mjs --base http://api-host:4000 --origin https://staging.example.com ...
# Reads only:
node infra/perf/load-test.mjs ... --writes off
```

Exit code 0 = targets met, 1 = missed, 2 = could not run. The test makes jobs named
"Load test ..." in the test company; archive them afterwards.

## Results

### 14 December 2026, developer laptop (not staging)

Built API (`NODE_ENV=production`), on the local test database (PGlite: one
in-process Postgres with a **single connection**, much slower than a managed
Postgres). Demo company from the seed.

| Run            | Users | Time | Requests       | Failed | p95    | Result |
| -------------- | ----- | ---- | -------------- | ------ | ------ | ------ |
| Reads + writes | 25    | 90 s | 10,934 (119/s) | 0      | 123 ms | PASS   |
| Stress         | 75    | 60 s | 7,826 (124/s)  | 0      | 604 ms | PASS   |

Per endpoint at 25 users (ms): job create p95 217, job note p95 183, calendar week
p95 124, invoice list p95 119, job list p95 119, overview report p95 122.

What it shows: the API comfortably meets the targets at pilot load. Throughput
stopped growing at about 124 requests a second because the local database has one
connection; that is the database, not the API. With 3x the users, p95 was still
under the 800 ms target.

What it does not show: network distance to the users, TLS, the web server in
front, a managed database's real speed, photo uploads (they go straight to
storage). **Run it again on staging** before the pilot and add the result here.

### Staging (to do before the pilot)

| Date | Users | Time  | Requests | Failed | p95 | Result |
| ---- | ----- | ----- | -------- | ------ | --- | ------ |
|      | 25    | 300 s |          |        |     |        |
|      | 75    | 120 s |          |        |     |        |

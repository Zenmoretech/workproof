# Deploying WorkProof (staging and production)

For whoever sets up hosting. The hosting provider is still an open decision
(docs/adr/0001), so this guide names what each part needs, not a vendor.
Do staging first, run the whole checklist there, then repeat for production.

## What runs

| Part           | What it is                                                                                     | Image                            | Needs                                           |
| -------------- | ---------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| web            | The site (Next.js) on port 3000. Forwards `/api/v1/*` to the API.                              | `infra/docker/web.Dockerfile`    | the API                                         |
| api            | The API (Express) on port 4000. Also runs timed work (sweeps, retries, automation, retention). | `infra/docker/api.Dockerfile`    | Postgres, object storage, email                 |
| worker         | Not used yet (a reserved BullMQ skeleton). Do not deploy it: the API does all timed work.      | `infra/docker/worker.Dockerfile` | Redis, Postgres                                 |
| Postgres 16    | All data. Row-level security keeps companies apart.                                            | managed service                  | daily backups + point-in-time recovery          |
| Object storage | Evidence photos and files (private bucket, S3-compatible)                                      | managed service                  | versioning + replica                            |
| Redis 7        | Rate-limit counters across several API servers; worker queues                                  | managed service                  | only if more than one API server, or the worker |
| Email (SMTP)   | Sign-in, approval, invoice and alert emails                                                    | any SMTP provider                | SPF, DKIM, DMARC on the sending domain          |

Only **web** is public. The API is reached through the site (`https://app.../api/v1`),
so the session cookie stays first-party. Put a TLS-terminating load balancer in front
of web. If the API must be reachable directly (for provider webhooks it is not needed,
they also go through the site), allow only the load balancer to reach it.

## Size for the pilot

One web server and one API server (each 1 vCPU, 1-2 GB RAM), Postgres with 2 vCPU /
4 GB and 20 GB storage, a 50 GB bucket. The local load test (docs/runbooks/load-testing.md)
handled 25 office users at a 123 ms p95 on a single database connection; a managed
Postgres with a pool of 10 is far above the pilot's needs.

## 1. Database

1. Create a Postgres 16 database `workproof` with an **owner** user (runs migrations).
2. Create the **app role** the API and worker use. Row-level security applies to it:
   ```sql
   CREATE ROLE workproof_app LOGIN PASSWORD '<long random>' NOSUPERUSER NOBYPASSRLS;
   GRANT CONNECT ON DATABASE workproof TO workproof_app;
   ```
   (Same as `infra/postgres/init/01-app-role.sql`.) Never give the API the owner login:
   the owner bypasses row-level security.
3. Turn on daily backups and point-in-time recovery (see the backup runbook).
4. Apply migrations as the owner, from a machine or CI job with the repository:
   ```bash
   DIRECT_URL=postgresql://owner:...@db-host:5432/workproof?sslmode=require \
   DATABASE_URL=$DIRECT_URL pnpm --filter @workproof/db exec prisma migrate deploy
   DATABASE_URL=$DIRECT_URL pnpm --filter @workproof/db verify-restore   # RLS check
   ```
   Do **not** run the seed on staging or production (it refuses to).

## 2. Object storage

A private bucket (no public read), versioning on, replication to a second region,
and an access key limited to that bucket: read, write, list and delete (`s3:GetObject`,
`s3:PutObject`, `s3:ListBucket`, `s3:DeleteObject`). Delete and list are used only by the
retention clean-up (deleted evidence after 30 days, closed companies after 60 days; see
`docs/legal/retention-schedule.md`). With versioning on, add a lifecycle rule that expires
**noncurrent versions after 30 days**, or deleted files stay in the bucket as old versions.
Allow the site's address in the bucket's CORS rules for `PUT` and `GET` (uploads go
straight from the phone to the bucket with signed links).

## 3. Settings (environment variables)

Set these on the **api** (and worker). Keep secrets in the host's secret store and the
team password manager, never in git.

| Setting                                                                   | Value                                                                                              |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                | `production`                                                                                       |
| `APP_ENV`                                                                 | `staging` or `production`                                                                          |
| `APP_URL`                                                                 | the site, e.g. `https://app.workproof.lk`                                                          |
| `API_PORT`                                                                | `4000`                                                                                             |
| `DATABASE_URL`                                                            | app role: `postgresql://workproof_app:...@host:5432/workproof?sslmode=require&connection_limit=10` |
| `DIRECT_URL`                                                              | owner login (only where migrations run)                                                            |
| `SESSION_SECRET`                                                          | 48+ random characters. Changing it signs everyone out and breaks old pay links                     |
| `STORAGE_DRIVER`                                                          | `s3`                                                                                               |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | the bucket                                                                                         |
| `EMAIL_TRANSPORT`                                                         | `smtp`                                                                                             |
| `SMTP_URL`                                                                | `smtps://user:pass@smtp.provider:465`                                                              |
| `EMAIL_FROM`                                                              | `WorkProof <no-reply@your-domain>`                                                                 |
| `RATE_LIMIT_STORE`                                                        | `memory` with one API server; `redis` with several                                                 |
| `REDIS_URL`                                                               | when Redis is used                                                                                 |
| `BACKGROUND_TASKS`                                                        | `on` in exactly one API server, `off` in the others                                                |
| `BREACHED_PASSWORD_CHECK`                                                 | `hibp`                                                                                             |
| `PUSH_TRANSPORT`                                                          | `webpush`                                                                                          |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`                                   | `npx web-push generate-vapid-keys`, once per environment                                           |
| `VAPID_SUBJECT`                                                           | `mailto:support@your-domain`                                                                       |
| `METRICS_TOKEN`                                                           | 32+ random characters, for the monitoring scraper                                                  |
| `CLAMAV_HOST`, `CLAMAV_PORT`                                              | a clamd sidecar, so uploads are virus-scanned                                                      |
| `AI_PROVIDER`                                                             | `openai` (each company still connects its own key)                                                 |
| `LOG_LEVEL`                                                               | `info`                                                                                             |

The **web** image needs, at build time: `APP_URL`, `API_URL` (where the web server
reaches the API, e.g. `http://api:4000`) and `STORAGE_PUBLIC_ORIGIN` (the bucket's
address, so the browser may load photos from it). Changing them needs a rebuild.

## 4. Build and start

```bash
docker build -f infra/docker/api.Dockerfile -t workproof-api:<git sha> .
docker build -f infra/docker/web.Dockerfile -t workproof-web:<git sha> \
  --build-arg APP_URL=https://app.workproof.lk --build-arg API_URL=http://api:4000 \
  --build-arg STORAGE_PUBLIC_ORIGIN=https://<bucket host> .
```

CI builds all three images on every push (they are not pushed anywhere yet). Tag
images with the git commit, so you always know what is running.

Health checks: api `GET /api/v1/health` (200 = up); web `GET /login` (200).

### Website on Netlify (instead of the web image)

The website can be hosted on Netlify; the API still runs on a server or container
host of its own. The build settings are in `netlify.toml` at the repository root,
so the dashboard only needs:

- **Base directory**: empty (the repository root). **Package directory**: `apps/web`.
  Leave the build command and publish directory empty: `netlify.toml` sets them.
- **Environment variables** (read when the site is built): `API_URL` (the API's public
  address), `APP_URL` (the site's address; Netlify's own address is used if empty)
  and `STORAGE_PUBLIC_ORIGIN` (the bucket's address).
- Do **not** copy `.env.production` into Netlify: it holds the API's secrets, which the
  website never needs. (`NODE_ENV=production` there would also skip the build tools;
  `netlify.toml` guards against that.)
- On the API, set `APP_URL` to the same site address. The API only accepts requests
  from that address, so sign-in works on the main site, not on deploy previews.

## 5. Every release

1. CI is green on the branch (tests, browser tests, image builds).
2. Back up (or check the last automatic backup is less than 24 hours old).
3. Apply migrations (step 1.4). Keep each migration safe for the release still
   running (add columns and tables first; remove old ones a release later), so the
   old servers keep working during the switch. If a release cannot follow that rule,
   stop the api for the few seconds of the migration.
4. Roll out the new api, then the new web.
5. Smoke test: sign in, open a job with photos, open the dispatch board, check
   `GET /api/v1/health`, watch the error rate for 15 minutes.

**Rolling back**: start the previous images again. Do not undo migrations by hand;
if a migration itself is wrong, restore from backup (backup runbook) or ship a fix.

## 6. Before the first real company

- [ ] Staging fully set up from this guide, and a restore practised on it
      (docs/runbooks/backup-and-restore.md).
- [ ] TLS on the site; `http://` redirects to `https://`.
- [ ] SPF, DKIM and DMARC pass for the sending domain (send a test sign-up email).
- [ ] `METRICS_TOKEN` set and alerts configured (docs/runbooks/incident-response.md, "Alerts").
- [ ] `BREACHED_PASSWORD_CHECK=hibp`, `CLAMAV_HOST` set, `PUSH_TRANSPORT=webpush`.
- [ ] The load test run against staging (docs/runbooks/load-testing.md).
- [ ] A security contact email published in SECURITY.md.
- [ ] Privacy Policy and Terms reviewed by a lawyer and published (versions in
      `TERMS_VERSION` / `PRIVACY_VERSION`).
- [ ] Platform admin accounts use two-step sign-in.

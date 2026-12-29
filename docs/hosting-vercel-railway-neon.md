# Hosting on Vercel, Railway and Neon

Step-by-step set-up for the chosen hosts. It needs no command line, except the
one-off random values in step 0. Do it once for **staging** (test data only),
check everything works, then repeat for **production**.

| Part             | Host                                | What runs there                                                 |
| ---------------- | ----------------------------------- | --------------------------------------------------------------- |
| Website          | **Vercel**                          | `apps/web` (Next.js). Forwards `/api/v1/*` to the API.          |
| API              | **Render** (free) or **Railway**    | `apps/api`, built from `infra/docker/api.Dockerfile`            |
| Database         | **Neon**                            | Postgres                                                        |
| Photos and files | **Cloudflare R2** (S3-compatible)   | Evidence photos, documents, thumbnails (private bucket)         |
| Email            | any SMTP service (e.g. **Brevo**)   | Sign-up, invitation, approval and invoice emails                |
| Card payments    | **Stripe** (test mode first), later | Set per company in the app, not here (see the end of the guide) |

Pick the **same region** everywhere, close to the users: Singapore (Neon "AWS Asia
Pacific (Singapore)", Render "Singapore" or Railway "Southeast Asia", Vercel `sin1`,
already set in `apps/web/vercel.json`).

Settings files already in the repository: `render.yaml` and `railway.json` (how
Render or Railway builds, migrates and health-checks the API) and `apps/web/vercel.json` (website region).

## 0. Make three random values

Keep them in the team password manager. Never put them in git or in chat.

- `SESSION_SECRET`: 48+ random characters.
- `APP_DB_PASSWORD`: 32+ random letters and digits (Neon wants long passwords).
- `METRICS_TOKEN` (optional): 32+ random characters.

Any password generator works (letters and digits only, to keep connection strings simple).

## 1. Neon (database)

1. Create a project: Postgres 17 (16 also works), region Singapore. The database is
   called `neondb` and its owner `neondb_owner`.
2. Open **SQL Editor** and create the login the API uses. Row-level security applies
   to this login, which keeps companies apart. The owner login would bypass it, so
   the API never uses it:
   ```sql
   CREATE ROLE workproof_app LOGIN PASSWORD '<APP_DB_PASSWORD>'
     NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
   GRANT CONNECT ON DATABASE neondb TO workproof_app;
   ```
3. From **Connect**, copy two connection strings. Remove `&channel_binding=require`
   if it is there; keep `sslmode=require`.
   - **Owner, direct** (Connection pooling **off**), for migrations. This becomes
     `DIRECT_URL`:
     `postgresql://neondb_owner:<owner password>@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
   - **App login, pooled** (pooling **on**: the host has `-pooler`). Put
     `workproof_app` and its password in place of the owner. This becomes
     `DATABASE_URL`:
     `postgresql://workproof_app:<APP_DB_PASSWORD>@ep-xxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&connection_limit=10&connect_timeout=15`
4. Backups: Neon keeps a restore window (point-in-time restore). On a paid plan, set
   it to 7 days or more for production. Practise one restore on staging
   (docs/runbooks/backup-and-restore.md).

The tables and the built-in data (permissions, system roles, plans) are created on each
deploy by `infra/docker/api-prepare.sh` (step 4 or 4b); nothing else to run here. It never
adds demo data on staging or production.

## 2. Cloudflare R2 (photos and files)

1. In Cloudflare, open **R2** and create a bucket, e.g. `workproof-evidence`, with
   location hint Asia-Pacific. Leave public access **off**.
2. **Manage API tokens**, then create an **Account API token** with **Object Read & Write**,
   limited to this bucket. Copy the **Access Key ID**, **Secret Access Key** and the
   **S3 endpoint** `https://<account id>.r2.cloudflarestorage.com`.
3. Bucket **Settings**, then **CORS policy**. Phones upload straight to the bucket, so
   allow the website's address (fill it in after step 5; add the staging and
   production addresses):
   ```json
   [
     {
       "AllowedOrigins": ["https://<your site>.vercel.app"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

(Cloudinary is not S3-compatible, so the app cannot use it without new code; R2 needs none.)

## 3. Email (SMTP)

Any SMTP service works. Example, Brevo: create an account, verify the sender address
(better: your own domain, with SPF, DKIM and DMARC), then **SMTP & API** gives a
login and key. The settings are:

- `SMTP_URL` = `smtp://<login>:<smtp key>@smtp-relay.brevo.com:587`
- `EMAIL_FROM` = `WorkProof <no-reply@your-domain>`

Without email, nobody can confirm their address, invite staff or receive invoices.

## 4. Railway (API)

1. **New project**, then **Deploy from GitHub repo**, then `Zenmoretech/workproof`. Railway reads
   `railway.json`: it builds the API image, runs the database migrations before each
   deploy, and checks `GET /api/v1/health`.
2. Service **Settings**: region Southeast Asia; **Networking**, then **Generate domain**
   (e.g. `workproof-api-production.up.railway.app`). Railway sets the port itself.
3. **Variables** (paste with the Raw Editor):

   ```
   NODE_ENV=production
   APP_ENV=staging            # production for the real one
   APP_URL=https://<your site>.vercel.app
   DATABASE_URL=<app login, pooled, from step 1>
   DIRECT_URL=<owner, direct, from step 1>
   SESSION_SECRET=<from step 0>
   TRUST_PROXY=2
   BACKGROUND_TASKS=on
   STORAGE_DRIVER=s3
   S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   S3_REGION=auto
   S3_BUCKET=workproof-evidence
   S3_ACCESS_KEY=<from step 2>
   S3_SECRET_KEY=<from step 2>
   EMAIL_TRANSPORT=smtp
   SMTP_URL=<from step 3>
   EMAIL_FROM=WorkProof <no-reply@your-domain>
   ```

   Optional: `METRICS_TOKEN`, `SENTRY_DSN` (error reports), and the phone alert keys
   `PUSH_TRANSPORT=webpush`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
   (`npx web-push generate-vapid-keys`). Not needed: Redis, the separate worker,
   ClamAV (uploads are then marked "not scanned").

   Why `TRUST_PROXY=2`: visitors reach the API through Vercel and then Railway's
   proxy, so the API looks two steps back for the visitor's address. Rate limits
   and sign-in records then see the visitor, not Vercel.

4. Deploy. In the deploy log, the pre-deploy step applies the migrations; the deploy
   turns green when `/api/v1/health` answers. Open
   `https://<railway domain>/api/v1/health` to check it says `ok`.

## 4b. Render instead of Railway (free plan)

Render's free plan runs the API at no cost (no card needed). Use this **or** step 4, not both.

1. Sign in to Render with GitHub and give it access to the repository.
2. **New**, then **Blueprint**, then pick the repository. Render reads `render.yaml`: a
   Docker web service called `workproof-api` in Singapore on the free plan. It
   generates `SESSION_SECRET` by itself.
3. Render asks for the values marked "sync: false": `APP_URL` (the Vercel address),
   `DATABASE_URL` and `DIRECT_URL` (step 1), and the bucket settings `S3_ENDPOINT`,
   `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` (step 2). Leave `SMTP_URL`
   empty for now: with `EMAIL_TRANSPORT=log`, emails (such as the sign-up confirmation
   link) appear in the service's **Logs** instead of being sent. Set `SMTP_URL` and
   `EMAIL_TRANSPORT=smtp` once you have an email service (step 3).
4. **Apply**. The first build takes several minutes. Each start applies the database
   migrations and the built-in data, then starts the API. When the service shows **Live**, open
   `https://workproof-api.onrender.com/api/v1/health` (your address is on the service page).
5. Use that address as `API_URL` in Vercel (step 5).

Without the Blueprint (**New**, then **Web Service**), fill the form like this:

- Language **Docker**, branch `main`, region **Singapore**, instance type **Free**.
- Root Directory: empty. Dockerfile Path: `./infra/docker/api.Dockerfile`.
- Under **Advanced**: Docker Build Context Directory `.`, Docker Command
  `sh /repo/infra/docker/api-start.sh` (no quotes), Health Check Path `/api/v1/health`.
- Environment: the same values as in `render.yaml`. Paste each value on its own,
  with no quotes and no `psql` in front (Neon's **Connect** box can show a `psql '...'`
  command; copy only the `postgresql://...` part).

Free plan limits, fine for testing and demos:

- After 15 minutes without visits the API sleeps. The next visit wakes it, which
  takes about a minute, so the first sign-in of the day is slow.
- While it sleeps, timed work waits: overdue reminders, retries and clean-ups run
  when it is awake.
- The API uses about 150 MB of memory when idle; the free plan has 512 MB.

## 5. Vercel (website)

1. **Add New**, then **Project**, then import `Zenmoretech/workproof`.
2. **Root Directory**: `apps/web` (keep "Include files outside the root directory" on).
   Framework: Next.js. Leave the build and install commands as detected (pnpm).
3. **Environment variables** (read at build time; redeploy after changing them):
   - `API_URL` = `https://<railway domain>` (no `/api/v1`)
   - `STORAGE_PUBLIC_ORIGIN` = `https://<account id>.r2.cloudflarestorage.com`
   - `APP_URL` = the site's address (optional: Vercel's production address is used if empty)
   - Optional: `NEXT_PUBLIC_SENTRY_DSN` (error reports from the website)
   - Do **not** set `NODE_ENV` or copy the API's secrets here.
4. Deploy. Open the site; `/login` should load.

Sign-in works on the main address only. Vercel's per-branch preview addresses are
refused by the API's cross-site check, which is on purpose.

## 6. Connect the two ends

- On Railway, `APP_URL` must be exactly the site's address (step 5). Change it and
  redeploy if you add your own domain later.
- In R2's CORS policy (step 2.3), the same address.

## 7. First account and the platform admin

1. On the site, **Sign up** your company and confirm the email.
2. Make your own account the platform admin, in Neon's SQL Editor:
   ```sql
   UPDATE users SET is_platform_admin = true WHERE lower(email) = lower('you@example.com');
   ```
   Sign out and in again; `/admin` opens. Turn on two-step sign-in for this account.

## 8. Check it works

- [ ] Sign up, confirm the email, sign in.
- [ ] Invite a staff member; the email arrives.
- [ ] Create a job, upload a photo from a phone, open it again (R2 and CORS work).
- [ ] Send a job for approval and approve it from the email link.
- [ ] Issue an invoice and download its PDF.
- [ ] `GET https://<railway domain>/api/v1/health` is `ok`; Railway logs show no errors.

## 9. Uptime alerts (free)

Get an email when the site or the API stops answering. On Render's free plan the
checks also keep the API awake, so nobody waits a minute for it to start.

1. Sign up at <https://uptimerobot.com> (free plan, no card).
2. **New monitor**: type **HTTP(s)**, URL `https://<api domain>/api/v1/health`,
   interval **5 minutes**, alert contact: your email.
3. A second monitor for the website: `https://<vercel address>/login`.
4. Optional: **Status pages**, then publish a public status page with both monitors.

A free Render service has 750 hours a month, enough for one API kept awake all month.
For errors inside the app, add `SENTRY_DSN` (API) and `NEXT_PUBLIC_SENTRY_DSN` (website)
from a free Sentry project; the code already reports to it.

## 10. Rolling back a bad release

Each push to `main` deploys the website (Vercel) and the API (Render). If a release
breaks something, put the last good version back first and fix it afterwards.

- **Website (Vercel):** the project → **Deployments** → the last good deployment →
  **⋯** → **Instant Rollback** (or **Promote to Production**). It takes seconds and
  needs no rebuild.
- **API (Render):** the service → **Events** (or **Deploys**) → the last good deploy
  → **Rollback**. Render starts that version again in a minute or two. If a deploy
  fails, Render keeps the previous version running, so nothing needs undoing.
- **Database:** migrations only add (expand first, remove old columns in a later
  release, spec §22), so the previous API version still works with the newer schema.
  Never undo a migration by hand. If a migration damaged data, restore with Neon's
  point-in-time copy (within its restore window) or the nightly backup
  (docs/runbooks/backup-and-restore.md), then ship a fix.
- **Afterwards:** revert the bad commit in the company repo with a pull request, copy
  it to the deploy repo as usual, and write down what happened
  (docs/runbooks/incident-response.md).

## Later: Stripe test payments

Nothing to set on the servers. Each company connects its own Stripe account in
**Settings, then Integrations, then Stripe**: the **secret key** (`sk_test_...` while testing)
and the **webhook signing secret**. In Stripe, add a webhook to the address shown on
that page (`https://<your site>/api/v1/integrations/webhooks/stripe/<company id>`) for
`checkout.session.completed` and `checkout.session.async_payment_succeeded`. Switch to live keys only when the company is ready.

## Costs and plan limits (check each pricing page)

- **Vercel**: the free Hobby plan is for non-commercial use only; a paying pilot
  needs Pro.
- **Render**: the free plan is enough to test and demo (it sleeps when idle); a
  small paid plan keeps it awake for real use.
- **Railway**: usage-based, with a small monthly plan; the API uses about 150 MB of
  memory when idle.
- **Neon**: a free plan exists (small storage, short restore window, the database
  sleeps when idle, so the first request after a pause is slower). Use a paid plan
  for production backups.
- **Cloudflare R2**: free up to 10 GB stored, no download fees; Cloudflare may ask
  for a payment method before R2 can be turned on. **Backblaze B2** is another
  S3-compatible bucket with 10 GB free (`S3_ENDPOINT` `https://s3.<region>.backblazeb2.com`,
  `S3_REGION` the region part, e.g. `us-west-004`).

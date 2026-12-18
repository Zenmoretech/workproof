# Incident response runbook

For whoever is on call for WorkProof. An incident is anything that stops companies
working (site down, sign-in broken, photos not uploading), loses or exposes data, or
looks like an attack. When in doubt, treat it as one: closing a false alarm is cheap.

Fill in the **contacts** table before the pilot starts and keep it in the team
password manager next to the production secrets.

## Contacts (fill in before launch)

| Role                                            | Who | How to reach             | Backup |
| ----------------------------------------------- | --- | ------------------------ | ------ |
| On call (first responder)                       |     | phone + WhatsApp         |        |
| Incident lead (decides, talks to customers)     |     |                          |        |
| Owner (approves customer and regulator notices) |     |                          |        |
| Hosting provider support                        |     | account id, support link |        |
| Database provider support                       |     |                          |        |
| Email provider support                          |     |                          |        |
| Lawyer (data breach notices)                    |     |                          |        |

## Severity

| Level    | Examples                                                                                                 | Respond within                             | Update customers               |
| -------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------ |
| **SEV1** | Site down for everyone; data from one company visible to another; data lost; signs of an attacker inside | 15 minutes, any hour                       | within 1 hour, then every hour |
| **SEV2** | A main feature broken for many (uploads, sign-in, approvals, emails); one company down                   | 1 hour in working hours, 4 hours otherwise | within 4 hours                 |
| **SEV3** | A feature broken for a few, with a work-around; an integration failing for one company                   | next working day                           | in the support reply           |

Raise the level if it gets worse. Lower it only when the cause is known.

## The first 15 minutes

1. **Say you have it.** Post in the team channel: "Looking at <what>, SEV<n>, I'm lead
   until handed over." Start a timeline (time, what you saw, what you did).
2. **Look.**
   - `GET https://<site>/api/v1/health` (200 = API up, database reachable).
   - Error rate and response times on the dashboard (`/metrics`).
   - API logs: filter by level `error`, then by `requestId` from a user's screenshot
     (every error shown to users includes its request id).
   - Security events in the logs: `csrf.rejected`, `auth.failed`,
     `auth.permission_denied`, `webhook rejected`, rate-limit spikes.
   - The hosting provider's status page and the database provider's.
3. **Stop the harm before fixing the cause** (pick what fits):
   - Bad release: roll back to the previous images (docs/deployment.md, "Rolling back").
   - One company affected or attacking: suspend the company from the platform admin
     area (`/admin`); its users are signed out and see "not available".
   - A leaked key: rotate it (see "Secrets" below).
   - A stolen account: suspend the user (Settings > Users); their sessions end at once.
   - An integration misbehaving: the company's admin disconnects it, or a platform
     admin suspends the company.
   - Abuse from addresses: block them at the load balancer / firewall.
4. **Tell people** (SEV1/SEV2): a short status note to affected companies, using the
   templates below. Say what is affected and when the next update comes. No guesses
   about causes.

## Playbooks

### Site or API down

1. Health check failing? Check the API servers are running and the last deploy.
   Roll back if it started with a release.
2. Database unreachable or out of connections? Check the provider dashboard; restart
   API servers one at a time; reduce `connection_limit` if the pool is exhausted.
3. Out of disk or memory on the database: scale up at the provider first, investigate after.

### Uploads failing

Usually storage: expired `S3_SECRET_KEY`, bucket policy or CORS changed, bucket full.
Phones keep failed photos in their offline queue and retry, so nothing is lost if
fixed within days. Tell field staff not to clear the app's data.

### Emails not arriving

Check the email provider dashboard (bounces, suspension) and DNS (SPF/DKIM/DMARC).
WorkProof retries failed sends; the notification list in the app still works.

### Data seen by the wrong company (always SEV1)

1. Suspend the affected companies if still happening.
2. Keep the logs: export the API logs for the period before anything rotates them.
3. Find the request ids and the code path. Row-level security in the database
   should make this impossible: check whether a query ran as the owner role, or a
   table is outside RLS (`pnpm --filter @workproof/db verify-restore` against a copy).
4. List exactly which records, which companies, and since when.
5. Go to "Personal data breach" below.

### Account takeover or suspicious sign-ins

Suspend the user in Settings > Users (this ends their sessions at once), ask them
to reset their password and turn on two-step sign-in, then make them active again. Check the company's activity log for what the attacker did.

### A provider is failing (SMS, WhatsApp, payments, maps)

The Integrations page shows "Problem" with the last error, and the company's admins
are told automatically. WorkProof keeps working: emails still go, and payment
messages are retried 5 times with growing waits, then kept as "dead". There is no
button to re-run a dead one yet: after checking it was not paid another way, an
engineer sets its row in `integration_events` back to `status = 'FAILED'`,
`next_attempt = now()` (owner login), and the next sweep (within 5 minutes) runs it.

### Restore needed

Follow docs/runbooks/backup-and-restore.md. Never restore over production for one
company's mistake; restore to a separate database and copy back what is needed.

## Personal data breach

If personal data may have been seen, changed, lost or taken by someone who should
not have it:

1. The incident lead tells the owner and the lawyer **the same day**.
2. Write down: what data, whose (which companies, how many people), when it started
   and stopped, what has been done.
3. **Notify within the legal time limits.** Under Sri Lanka's Personal Data Protection
   Act No. 9 of 2022, and the GDPR for any EU residents (72 hours to the regulator),
   the lawyer confirms who must be told and by when. WorkProof is usually the
   processor: tell each affected company (the controller) without delay so they can
   meet their own duties.
4. Keep every notice and the timeline.

## Secrets

| Secret                      | How to rotate                                                       | Effect                                                                                            |
| --------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`            | set a new value, restart api                                        | everyone signed out; old pay links and sealed integration keys stop working (companies reconnect) |
| Database passwords          | change at the provider, update `DATABASE_URL`/`DIRECT_URL`, restart | none if done in order                                                                             |
| `S3_*` keys                 | new key at the provider, update, restart, delete old key            | none                                                                                              |
| `SMTP_URL`                  | new credentials, update, restart                                    | none                                                                                              |
| `VAPID_*`                   | new pair, update, restart                                           | everyone must switch phone alerts on again                                                        |
| `METRICS_TOKEN`             | new value in api and the scraper                                    | none                                                                                              |
| A company's integration key | the company disconnects and connects again with a new key           | none                                                                                              |

## Alerts (set up before launch)

From `/metrics` (Prometheus text), the error reports (Sentry, with `SENTRY_DSN` /
`NEXT_PUBLIC_SENTRY_DSN` set) and the logs:

- API health check failing for 2 minutes: page on call (SEV1).
- 5xx responses above 2% for 5 minutes: page on call.
- p95 response time above 1.5 s for 10 minutes: message the team.
- A new kind of error in Sentry, or `workproof_errors_total` rising fast: message the team.
- `workproof_background_task_failures_total` rising for 30 minutes, or
  `workproof_outbox_oldest_pending_seconds` above 900 (background work stuck; check the
  worker, or the API with `BACKGROUND_TASKS=on`): message the team.
- `workproof_outbox_failed_24h` above 0: look at the set-aside events next working day.
- `workproof_security_events_total` for `auth.failed`, `csrf.rejected` or
  `rate_limit.exceeded` 10x above normal for 10 minutes: message the team.
- Database storage above 80%, connections above 80%: message the team.
- No database backup in 26 hours: message the team.

## After every SEV1 and SEV2

Within 5 working days, write a short review (no blame): what happened, the
timeline, why it happened, what stopped it, and the follow-up actions with owners
and dates. Add new checks or tests so the same thing is caught earlier.

## Status message templates

**Started**: "We are looking into a problem with <feature>. <Who> may see <symptom>.
Your data is safe / We are checking whether any data is affected. Next update by <time>."

**Fixed**: "The problem with <feature> was fixed at <time>. It started at <time>.
<One line on what happened.> <Anything they need to do, or 'You do not need to do anything.'>
Sorry for the trouble."

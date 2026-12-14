# Pre-launch security self-review

**Date:** 14 December 2026. **Scope:** the API, web app and database as on branch
`feat/launch-prep` (includes push alerts, extra fields, automation and the new
integrations). **Method:** a review of the code against the spec §19 controls and
the OWASP Top 10, a dependency audit, and tests for each finding.

This is a self-review by the developer, not an independent penetration test. Book
one before opening WorkProof to the public (see "Still to do").

## Findings and fixes

| #   | Finding                                                                                                                                                                                                                                                              | Risk            | Fixed by                                                                                                                    | Test                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | **Server-side request forgery through push addresses.** A browser gives the API the address to send its alerts to; any https address was accepted, so a signed-in user could make the server send requests to internal addresses (cloud metadata, private services). | High            | Only the browser push services are accepted (Google FCM, Mozilla, Apple, Windows), on subscribe and again before each send. | `adapters/push/provider.test.ts`; integration test refuses `https://169.254.169.254/...` |
| 2   | **Secret link tokens in request logs.** Approval links, pay links and calendar links carry their key in the URL path, and every request's URL was written to the logs. Anyone with log access could use them.                                                        | Medium          | The request logger masks token-like path parts (40+ URL-safe characters; ids stay readable) and token-like query values.    | `common/logger/mask-url.test.ts`                                                         |
| 3   | **Open redirect after sign-in.** `/login?next=/\example.org` passed the "starts with one slash" check, and browsers read `/\` as `//`, so sign-in could send people to another site (phishing).                                                                      | Medium          | `next` must be a path on this site with no backslashes, spaces or control characters.                                       | `e2e/security.spec.ts`                                                                   |
| 4   | **PayHere payments blocked by the security policy.** The site only allowed forms to post to itself (`form-action 'self'`), which would have stopped the PayHere payment form. Not a vulnerability, but online payments would have failed.                            | (Bug)           | The pay page alone may also post to PayHere's two addresses.                                                                | `e2e/security.spec.ts`                                                                   |
| 5   | **No automatic check that new tables are under row-level security.** A future migration could add a company table and forget RLS.                                                                                                                                    | Medium (future) | `pnpm --filter @workproof/db verify-restore` checks every table with a `tenant_id`; CI runs it after migrations.            | CI step "Every company table is under row-level security"                                |
| 6   | **Background work would run twice with two API servers.** Sweeps and automation rules run inside the API.                                                                                                                                                            | Low             | `BACKGROUND_TASKS=off` on all API servers but one (docs/deployment.md).                                                     |                                                                                          |

## What was checked and found in order

- **Company separation**: row-level security forced on all 36 company tables; the app
  connects as `workproof_app` (no superuser, no RLS bypass); tables outside RLS are the
  documented ones looked up before a company is known. Tenant isolation tests in CI.
- **Access control**: every company route checks a permission or module; branch-scoped
  staff see only their branch; field staff see only their jobs; portal customers see
  only their own records; staff 403s tested across modules.
- **Sessions**: random 256-bit tokens, only a hash stored; `HttpOnly`, `SameSite=Lax`,
  `Secure` in production; 14-day lifetime; suspended people are signed out at once;
  two-step sign-in (TOTP) available.
- **CSRF**: state-changing requests with cookies must come from the site's own origin.
- **Passwords**: Argon2 hashing, 12+ characters, optional breached-password check
  (`BREACHED_PASSWORD_CHECK=hibp`, to be on in production); sign-in and reset are
  rate-limited.
- **Input**: every body, query and path is validated (zod); unknown fields dropped;
  no raw SQL built from input; CSV exports neutralise spreadsheet formulas.
- **Errors**: users see a message and a request id, never stack traces.
- **Files**: uploads go straight to a private bucket with short-lived signed links;
  type and size checked; optional virus scan (ClamAV).
- **Provider messages (webhooks)**: HMAC signatures with a 5-minute window (WorkProof
  format, Stripe); PayHere md5sig keyed by order so a replay records nothing; each
  event processed once.
- **Secrets**: integration keys sealed with AES-256-GCM and never sent to a browser;
  pay links signed with the server secret; nothing secret in the images or git.
- **Headers**: CSP, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy,
  permissions policy, HSTS on https.
- **Dependencies**: `pnpm audit --prod` found **no known vulnerabilities**; CI fails on
  high or critical ones.
- **Logs**: passwords, tokens, cookies, keys and signatures are redacted.

## Still to do (recommended before or during the pilot)

1. **Independent penetration test** before public launch (budget item for the owner).
2. **Switch on in production**: `BREACHED_PASSWORD_CHECK=hibp`, ClamAV (`CLAMAV_HOST`),
   `METRICS_TOKEN` with alerts.
3. **Require two-step sign-in for platform admins** (today it is available, not forced).
4. **CSP without `'unsafe-inline'` scripts** (per-request nonces; Next.js needs them for
   its inline scripts). Tracked in docs/adr/0002.
5. **A reset procedure for lost two-step devices**, with identity checks (support.md).
6. **Publish a security contact email** in SECURITY.md.

Accepted for the pilot: a person who knows another person's push address (a long
secret held by their browser) could move that browser's alerts to their own
account; the address is never shown in the app.

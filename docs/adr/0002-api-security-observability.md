# ADR 0002: API standards, security and observability baseline

- Status: Accepted
- Date: 2026-11-30
- Spec: B6 (§13), B7 (§18), B8 (§19), B9 (§20)

## Decision

These are built into the shared code, so every feature gets them by default.

### API (B6)

| Rule                                                                         | Where                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Base path `/api/v1`, JSON, standard success and error shapes                 | `apps/api/src/app.ts`, `common/http/response.ts`, `common/errors/` |
| Request id on every response, log line and error                             | `common/middleware/request-id.ts`, `app.ts`                        |
| Zod validation of body, query and params                                     | `common/middleware/validate.ts`                                    |
| Pagination with a hard limit of 100 (cursor preferred; page/limit for admin) | `common/http/pagination.ts`                                        |
| Idempotency keys for sensitive creates and payment callbacks                 | `common/idempotency/` + `idempotency_keys` table                   |
| Signed webhooks: HMAC, constant-time compare, 5-minute replay window         | `common/security/webhook-signature.ts`                             |
| Upload allowlist (type + matching extension + size)                          | `packages/shared/src/uploads.ts`                                   |
| Out-of-scope records return 404                                              | `common/policy/authorize.ts`                                       |
| OpenAPI 3.1, tested against the mounted routes and error codes               | `docs/openapi.yaml`, `src/openapi.test.ts`                         |

### Security (B8)

- Row-Level Security with a non-superuser app role (ADR in migration `20261130000000`).
- CSRF: state-changing requests that carry cookies must come from the web app's origin.
- Rate limits for login, password reset, upload URLs and public links (Redis-backed in
  production so limits hold across instances).
- Security headers: helmet on the API (HSTS in production); CSP, frame blocking,
  `nosniff`, referrer and permissions policies on the web app (HSTS when served over HTTPS).
- Lint rule bans `$queryRawUnsafe` / `$executeRawUnsafe` (no string-built SQL).
- Dependency scanning: `pnpm audit` in CI (fails on high or critical) and weekly Dependabot PRs.
  The 7 advisories found on 2026-11-30 are fixed: Zod upgraded to v4; patched
  `postcss`, `effect` and `deepmerge-ts` forced through `pnpm.overrides` in the root
  `package.json`. Remove each override once its parent package ships the fix.
- Request timeouts on the API server.

### Observability (B9)

- JSON logs with `service`, `env`, ISO timestamp, `requestId`, `tenantId`, `actorId`.
- Passwords, tokens, cookies, signatures and card data are redacted; `maskEmail` and
  `maskPhone` for personal data that must be logged.
- Security events with fixed names for alerting: `auth.failed`,
  `auth.permission_denied`, `rate_limit.exceeded`, `csrf.rejected`,
  `webhook.signature_invalid`, `idempotency.key_reused`.

## Not yet done (owner: before pilot unless noted)

| Item                                                                                                                                                    | Plan                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSP still allows inline scripts                                                                                                                         | Move to per-request nonces once auth middleware exists (F1)                                                                                                               |
| Metrics and dashboards (latency p95, error rate, DB pool, queue depth, failed jobs, upload and delivery failures, webhook failures, AI cost per tenant) | Done (Dec 2026): `GET /metrics` has request rate and latency, errors, failed background tasks, security events and outbox depth. Dashboards: with the hosting choice (D3) |
| Sentry error reporting                                                                                                                                  | Done (Dec 2026): `SENTRY_DSN` (API, worker) and `NEXT_PUBLIC_SENTRY_DSN` (website); see docs/deployment.md                                                                |
| Malware scanning of uploads                                                                                                                             | F10: scan status on each evidence file; files are private until clean                                                                                                     |
| MFA, session alerts, password reset controls                                                                                                            | F1 / F2                                                                                                                                                                   |
| Retention periods for job records, evidence, logs and backups                                                                                           | Product owner + legal decision (see below)                                                                                                                                |
| Encryption at rest, managed secrets, least-privilege cloud accounts, backups and restore drills                                                         | D3 / D4 with the hosting choice                                                                                                                                           |
| Privacy workflows (access, correction, export, deletion), DPAs, subprocessors list                                                                      | Before pilot; needs legal advice (Sri Lanka PDPA, GDPR where relevant)                                                                                                    |

## Capacity planning (B7)

Do not size infrastructure before measuring. For the pilot, record these assumptions
and replace them with measured values after 4-8 weeks:

| Assumption                      | Pilot guess (validate)                  |
| ------------------------------- | --------------------------------------- |
| Tenants                         | 5-10                                    |
| Users per tenant                | 5-50                                    |
| Jobs per tenant per day         | 10-100                                  |
| Evidence per job / average size | 4-10 photos / ~1.5 MB after compression |
| Concurrent sessions             | < 200                                   |
| Retention                       | TBD (decision needed)                   |

Targets to measure against: common list/detail API p95 under 500 ms, 99.5% monthly
availability (spec §18).

## Open decisions

- Retention periods per record type (job records, evidence, logs, backups).
- Security contact address and incident owner.
- Monitoring stack (with the hosting region decision in ADR 0001).

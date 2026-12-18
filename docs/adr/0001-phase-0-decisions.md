# ADR 0001: Phase 0 stack decisions

- Status: accepted (open items listed below)
- Date: 2026-11-28

## Context

The implementation plan (Nov 26, 2026) and the developer documentation v1 (spec) set the stack.
Phase 0 sets up the monorepo so that `pnpm dev` starts web, api and worker against local
Postgres, Redis and MinIO, and CI is green.

## Decisions

| Area       | Decision                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Repo       | pnpm workspaces + Turborepo. Internal packages (`db`, `shared`) ship TypeScript source.                                                       |
| Web        | Next.js 15 App Router, React 19, Tailwind CSS 3 + shadcn/ui conventions, next-intl (en, ta).                                                  |
| API        | Express 5 modular monolith under `/api/v1`, bundled with tsup for production.                                                                 |
| Worker     | Changed (Dec 2026): no BullMQ/Redis. Timed work uses database tables (outbox, claimed rows), runs in the API or in `apps/api/dist/worker.js`. |
| ORM        | Prisma 6 (spec allowed Prisma or Sequelize).                                                                                                  |
| Validation | Zod schemas in `packages/shared`, shared by web forms and API requests.                                                                       |
| Tenancy    | `tenant_id` on every tenant-owned row + Postgres RLS (`FORCE`) via `withTenant()`.                                                            |
| Money      | `decimal.js` in code, `NUMERIC` in the DB, ISO 4217 code on every amount.                                                                     |
| Errors     | Spec §13 shape: `{ error: { code, message, details?, requestId } }`.                                                                          |
| Locale     | Cookie-based (`NEXT_LOCALE`), no `/en` or `/ta` URL prefix.                                                                                   |
| Passwords  | Argon2id (`@node-rs/argon2`) if WorkProof runs its own auth (see open item 1).                                                                |

### RLS scope in Phase 0

Under RLS: `branches`, `customers`, `customer_sites`, `customer_contacts`, `activity_events`.
Not under RLS, because they are read before a tenant is known or are global: `tenants`,
`users`, `sessions`, `memberships`, `invitations`, `roles`, `permissions`, `role_permissions`,
`outbox_events`. The API must scope those itself. Every new tenant-owned table goes into both
`packages/db/sql/rls-policies.sql` and a migration.

## Open decisions (Phase 0 checklist, owner to decide)

1. **Identity**: own auth (email + password, Argon2id, sessions table is ready) or a provider
   (Auth0, Clerk, Cognito, ...). `users.provider_id` exists for the provider route.
2. **Payment gateway**: e.g. PayHere, Stripe, or a local bank gateway. Affects F12 webhooks.
3. **File storage in production**: AWS S3, Cloudflare R2, or another S3-compatible store.
4. **Hosting region**: needed for data residency and the deploy workflow.

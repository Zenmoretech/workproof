# WorkProof

Every Job. Every Action. Every Proof.

A multi-tenant field-service platform: company console, staff PWA and customer portal (web),
an Express API, in one pnpm + Turborepo monorepo. Background work (sweeps, retries,
automation rules, data retention) runs inside the API by default, or in a separate worker
process built from the same code (`node dist/worker.js`; see docs/deployment.md).

## Requirements

- Node.js 22+ (see `.nvmrc`)
- pnpm 9 (`npm i -g pnpm@9` or `corepack enable`)
- Docker (for Postgres, Redis, MinIO and Mailpit)

## Getting started

```bash
pnpm install
cp .env.example .env
pnpm infra:up                 # postgres :5432, redis :6379, minio :9000/:9001, mailpit :8025
pnpm db:migrate               # apply migrations (incl. RLS policies)
pnpm db:seed                  # permissions, system roles, plans; demo tenant (local only)
pnpm dev                      # web :3000, api :4000 (background work runs in the api)
```

Demo login after seeding: `owner@demo.workproof.local` / `demo-password-123` (local only).

Check the API: <http://localhost:4000/api/v1/health> and `/api/v1/health/ready` (checks the DB).

Emails (address confirmation, password reset) go to Mailpit at <http://localhost:8025> with
`EMAIL_TRANSPORT=smtp`. With the default `EMAIL_TRANSPORT=log` the full email, including
its link, is printed in the API log instead.

### No Docker? Quick local database

`pnpm db:lite` runs Postgres inside Node (PGlite), with nothing to install. In a second
terminal, point the app at it and set it up:

```bash
pnpm db:lite                  # keeps running; data is saved in .pglite/
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable&pgbouncer=true&connection_limit=1"
export DIRECT_URL="$DATABASE_URL"
pnpm --filter @workproof/db migrate:deploy && pnpm db:seed
pnpm --filter @workproof/api dev   # and pnpm --filter @workproof/web dev
```

PGlite starts as the database superuser, which skips Row-Level Security. After
migrating and seeding, switch it to the app's restricted role so RLS is enforced just
like in production (PGlite shares one session, so this applies to every connection):

```bash
echo "SET ROLE workproof_app;" | pnpm --filter @workproof/db prisma db execute --stdin --url "$DATABASE_URL"
```

Redis-backed features still need Docker. GitHub CI also checks isolation against real
Postgres on every push.

## Scripts

| Command            | What it does                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `pnpm dev`         | Run web and api in watch mode                                                                 |
| `pnpm build`       | Build everything                                                                              |
| `pnpm typecheck`   | TypeScript check across all packages                                                          |
| `pnpm lint`        | ESLint (one config at the root)                                                               |
| `pnpm format`      | Prettier                                                                                      |
| `pnpm test`        | Vitest unit/integration tests                                                                 |
| `pnpm e2e`         | Playwright end-to-end tests (run `pnpm build` first; `PW_CHANNEL=msedge` uses installed Edge) |
| `pnpm e2e:install` | Download Playwright Chromium (only needed without `PW_CHANNEL`)                               |
| `pnpm db:migrate`  | `prisma migrate dev`                                                                          |
| `pnpm db:seed`     | Seed permissions, roles and plans; the demo tenant only when APP_ENV is local or development  |
| `pnpm db:lite`     | Postgres in Node without Docker (no RLS; see above)                                           |

## Layout

```
apps/web      Next.js 15: company console (/app), staff PWA (/staff), portal (/portal), admin (/admin)
apps/api      Express modular monolith, /api/v1 (dist/server.js); dist/worker.js runs the background work on its own
packages/db       Prisma schema, migrations, seed, RLS, withTenant()
packages/shared   Zod schemas, permissions, roles, statuses, job state machine, money helpers
packages/config   Shared tsconfig and ESLint presets
```

## Rules from day one

- Every tenant-owned query goes through `withTenant(tenantId, tx => ...)`. Never read `tenant_id` from the request body.
- Money uses `decimal.js` / `Prisma.Decimal`, never JS `number`, and always carries an ISO currency code.
- Timestamps are `timestamptz` in UTC, formatted in the tenant's timezone only in the UI.
- UI text comes from `apps/web/messages/en.json` and `ta.json`, never hard-coded.
- Job status changes only go through `POST /jobs/:id/transitions` and the state machine.

Build features in order F1 → F16 (see `docs/` and the implementation plan). Decisions are in `docs/adr/`.
Branches: `feat/F5-job-state-machine`. Commits: Conventional Commits.

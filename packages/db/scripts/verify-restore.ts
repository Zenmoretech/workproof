/* eslint-disable no-console -- a command-line report */
/**
 * After a restore (docs/runbooks/backup-and-restore.md), checks that the copy is
 * complete and still keeps companies apart, before anyone is let back in:
 *
 *   DATABASE_URL=<restored copy, owner role> pnpm --filter @workproof/db verify-restore
 *
 * 1. every migration in prisma/migrations is applied, none failed;
 * 2. every table with a tenant_id column has row-level security switched on and
 *    forced (except the few that are reached only by person, listed below);
 * 3. the app role exists and cannot bypass row-level security;
 * 4. row counts of the main tables, to compare with the source.
 * Exits 1 on any failed check.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Tables with tenant_id that are deliberately outside RLS, as the migrations say:
 * looked up before a company is known (by person, token or hash), or the
 * platform's own records. The API scopes these by company itself.
 */
const NOT_UNDER_RLS = new Set([
  'tenants',
  'memberships',
  'sessions',
  'invitations', // by token hash
  'roles', // system roles have no company
  'portal_accounts',
  'push_subscriptions',
  'outbox_events',
  'approval_links',
  'subscriptions', // platform billing
  'support_access', // platform support
  'platform_audit_events',
]);
const COUNTED = [
  'tenants',
  'users',
  'customers',
  'jobs',
  'evidence_files',
  'approvals',
  'invoices',
  'payments',
  'activity_events',
];

const prisma = new PrismaClient();
const results: { check: string; ok: boolean; detail: string }[] = [];
const note = (check: string, ok: boolean, detail: string) => results.push({ check, ok, detail });

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const folders = readdirSync(path.join(here, '..', 'prisma', 'migrations'), {
    withFileTypes: true,
  })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const applied = await prisma.$queryRaw<
    { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]
  >`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
  const done = new Set(
    applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name),
  );
  const missing = folders.filter((f) => !done.has(f));
  note(
    'migrations',
    missing.length === 0,
    missing.length ? `not applied: ${missing.join(', ')}` : `${folders.length} applied`,
  );

  const tables = await prisma.$queryRaw<
    { table: string; rls: boolean; forced: boolean }[]
  >`SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM information_schema.columns col
                     WHERE col.table_schema = 'public' AND col.table_name = c.relname
                       AND col.column_name = 'tenant_id')`;
  const open = tables.filter((t) => !NOT_UNDER_RLS.has(t.table) && !(t.rls && t.forced));
  note(
    'row-level security',
    open.length === 0,
    open.length
      ? `not forced on: ${open.map((t) => t.table).join(', ')}`
      : `${tables.filter((t) => !NOT_UNDER_RLS.has(t.table)).length} company tables protected`,
  );

  const role = await prisma.$queryRaw<
    { rolsuper: boolean; rolbypassrls: boolean }[]
  >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'workproof_app'`;
  note(
    'app role',
    role.length === 1 && !role[0]!.rolsuper && !role[0]!.rolbypassrls,
    role.length ? 'workproof_app: no superuser, no RLS bypass' : 'workproof_app is missing',
  );

  const counts: string[] = [];
  for (const t of COUNTED) {
    const [row] = await prisma.$queryRaw<{ n: bigint }[]>(
      // Table names come from the fixed COUNTED list above, never from input.
      Prisma.sql`SELECT count(*)::bigint AS n FROM ${Prisma.raw(`"${t}"`)}`,
    );
    counts.push(`${t}=${row?.n ?? 0}`);
  }
  note('row counts (compare with the source)', true, counts.join(' '));

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.check}: ${r.detail}`);
  const failed = results.some((r) => !r.ok);
  console.log(failed ? '\nThe restored copy is NOT ready.' : '\nThe restored copy passed.');
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());

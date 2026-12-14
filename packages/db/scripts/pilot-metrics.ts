/* eslint-disable no-console -- a command-line report */
/**
 * Pilot success metrics (spec §2 "Product success metrics";
 * docs/legal/pilot-success-metrics.md says what each one means):
 *
 *   pnpm --filter @workproof/db pilot-metrics -- [--from 2027-01-01] [--to 2027-01-31]
 *       [--exclude demo-cleaning,another-slug] [--json]
 *
 * Read-only. Works with the app's database role: each company is read inside its own
 * transaction with app.tenant_id set, so row-level security stays on.
 * Default period: the last 28 days.
 */
import { Prisma, PrismaClient } from '@prisma/client';

const DAY = 86_400_000;

export type Ratio = { hit: number; of: number };

export type CompanyMetrics = {
  slug: string;
  name: string;
  /** null while the company is younger than 7 days and not yet activated. */
  activated: boolean | null;
  /** Weeks in the period with meaningful activity, of the whole weeks in the period. */
  activeWeeks: Ratio;
  documentedCompletions: Ratio;
  approvalDecisions: Ratio;
  invoicedBillableJobs: Ratio;
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function pct(r: Ratio): string {
  return r.of === 0 ? '  n/a' : `${Math.round((100 * r.hit) / r.of)}%`.padStart(5);
}

export function sum(rs: Ratio[]): Ratio {
  return rs.reduce((a, r) => ({ hit: a.hit + r.hit, of: a.of + r.of }), { hit: 0, of: 0 });
}

/** A week counts as active with at least this many job events from at least one person. */
export const ACTIVE_WEEK_EVENTS = 5;

type Tx = Prisma.TransactionClient;
const one = async (tx: Tx, q: Prisma.Sql) =>
  ((await tx.$queryRaw<{ hit: bigint; of: bigint }[]>(q))[0] ?? { hit: 0n, of: 0n }) as {
    hit: bigint;
    of: bigint;
  };
const ratio = (r: { hit: bigint | null; of: bigint | null }): Ratio => ({
  hit: Number(r.hit ?? 0),
  of: Number(r.of ?? 0),
});

async function companyMetrics(
  tx: Tx,
  t: { id: string; createdAt: Date },
  from: Date,
  to: Date,
  now: Date,
) {
  // Activation: a job created and someone assigned to a job within 7 days of sign-up.
  const deadline = new Date(t.createdAt.getTime() + 7 * DAY);
  const [act] = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM job_assignments a JOIN jobs j ON j.id = a.job_id
      WHERE j.created_at <= ${deadline} AND a.assigned_at <= ${deadline}
    ) AS ok`;
  const activated = act?.ok ? true : now < deadline ? null : false;

  // Weekly active usage: whole 7-day weeks in the period with enough job activity.
  let weeks = 0;
  let active = 0;
  const end = Math.min(to.getTime(), now.getTime()) + 1; // only weeks that are over
  for (let start = from.getTime(); start + 7 * DAY <= end; start += 7 * DAY) {
    if (start + 7 * DAY <= t.createdAt.getTime()) continue; // before the company existed
    weeks += 1;
    const [w] = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM activity_events
      WHERE entity_type = 'job' AND actor_id IS NOT NULL
        AND occurred_at >= ${new Date(start)} AND occurred_at < ${new Date(start + 7 * DAY)}`;
    if (Number(w?.n ?? 0) >= ACTIVE_WEEK_EVENTS) active += 1;
  }

  // Job completion visibility: completed jobs with at least one received evidence file
  // and every required checklist item answered.
  const documented = await one(
    tx,
    Prisma.sql`
      SELECT count(*) FILTER (WHERE
               EXISTS (SELECT 1 FROM evidence_files e
                       WHERE e.job_id = j.id AND e.status = 'AVAILABLE' AND e.deleted_at IS NULL)
               AND NOT EXISTS (
                 SELECT 1 FROM checklist_items i
                 WHERE i.template_id = j.checklist_template_id AND i.required
                   AND NOT EXISTS (SELECT 1 FROM job_checklist_responses r
                                   WHERE r.job_id = j.id AND r.item_id = i.id))
             )::bigint AS hit,
             count(*)::bigint AS of
      FROM jobs j
      WHERE j.completed_at >= ${from} AND j.completed_at < ${to}`,
  );

  // Customer approval rate: approvals asked for in the period that got a decision.
  const approvals = await one(
    tx,
    Prisma.sql`
      SELECT count(*) FILTER (WHERE status IN ('APPROVED', 'REJECTED', 'OVERRIDDEN'))::bigint AS hit,
             count(*)::bigint AS of
      FROM approvals
      WHERE status <> 'CANCELLED' AND requested_at >= ${from} AND requested_at < ${to}`,
  );

  // Invoice linkage: billable jobs completed in the period with a (not void) invoice.
  const invoiced = await one(
    tx,
    Prisma.sql`
      SELECT count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM invoices v WHERE v.job_id = j.id AND v.status <> 'VOID'))::bigint AS hit,
             count(*)::bigint AS of
      FROM jobs j
      WHERE j.billable AND j.completed_at >= ${from} AND j.completed_at < ${to}`,
  );

  return {
    activated,
    activeWeeks: { hit: active, of: weeks },
    documentedCompletions: ratio(documented),
    approvalDecisions: ratio(approvals),
    invoicedBillableJobs: ratio(invoiced),
  };
}

export async function pilotMetrics(
  prisma: PrismaClient,
  opts: { from: Date; to: Date; exclude?: string[]; now?: Date },
): Promise<CompanyMetrics[]> {
  const now = opts.now ?? new Date();
  const tenants = await prisma.tenant.findMany({
    where: { slug: { notIn: opts.exclude ?? [] }, createdAt: { lt: opts.to } },
    select: { id: true, slug: true, name: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const out: CompanyMetrics[] = [];
  for (const t of tenants) {
    const m = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${t.id}, true)`;
      return companyMetrics(tx, t, opts.from, opts.to, now);
    });
    out.push({ slug: t.slug, name: t.name, ...m });
  }
  return out;
}

async function main() {
  const to = arg('to') ? new Date(`${arg('to')}T23:59:59.999Z`) : new Date();
  const from = arg('from')
    ? new Date(`${arg('from')}T00:00:00Z`)
    : new Date(to.getTime() - 28 * DAY);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    console.error('Use --from and --to as YYYY-MM-DD, with --from before --to.');
    process.exit(2);
  }
  const exclude = (arg('exclude') ?? '').split(',').filter(Boolean);
  const prisma = new PrismaClient();
  try {
    const rows = await pilotMetrics(prisma, { from, to, exclude });
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({ from, to, companies: rows }, null, 2));
      return;
    }
    const day = (d: Date) => d.toISOString().slice(0, 10);
    console.log(`Pilot metrics ${day(from)} to ${day(to)} (${rows.length} companies)\n`);
    console.log('company                    activated  weekly  documented  approvals  invoiced');
    for (const r of rows) {
      const a = r.activated === null ? 'pending' : r.activated ? 'yes' : 'no';
      console.log(
        `${r.slug.slice(0, 26).padEnd(26)} ${a.padEnd(9)} ${pct(r.activeWeeks)}   ${pct(r.documentedCompletions)}       ${pct(r.approvalDecisions)}      ${pct(r.invoicedBillableJobs)}`,
      );
    }
    const decided = rows.filter((r) => r.activated !== null);
    const activated = rows.filter((r) => r.activated);
    const weekly = sum(activated.map((r) => r.activeWeeks));
    console.log('\nAll companies                                   target');
    console.log(
      `Activation (first job + assignee in 7 days)  ${pct({ hit: activated.length, of: decided.length })}   70%+`,
    );
    console.log(`Weekly active (activated companies)          ${pct(weekly)}   60%+`);
    console.log(
      `Completed jobs fully documented              ${pct(sum(rows.map((r) => r.documentedCompletions)))}   90%+`,
    );
    console.log(
      `Approvals with a recorded decision           ${pct(sum(rows.map((r) => r.approvalDecisions)))}   baseline`,
    );
    console.log(
      `Billable completed jobs invoiced             ${pct(sum(rows.map((r) => r.invoicedBillableJobs)))}   85%+`,
    );
    console.log('\nNot in the database: time to create a job, availability, support tickets.');
    console.log('See docs/legal/pilot-success-metrics.md for where those come from.');
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && /pilot-metrics\.[tj]s$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

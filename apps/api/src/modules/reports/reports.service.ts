import { prisma, withTenant, type Prisma } from '@workproof/db';
import { dayStart, nextDay } from '../../common/dates';
import {
  SCHEDULED_WORK_STATUSES,
  currencyDecimals,
  formatJobNumber,
  roundMoney,
  sumMoney,
  type ReportQuery,
} from '@workproof/shared';
import type { AuthContext } from '../../types/express';
import { csvCell } from '../customers/customers.policy';
import { formatInvoiceNumber } from '../invoices/invoices.service';

/**
 * F13 reporting (spec §6.10). Every report says its time zone, currency, date
 * range and when it was generated. Branch-limited people only see their branches'
 * jobs (and invoices for those jobs), in screens and exports alike (AC-14).
 */

export { dayStart } from '../../common/dates';

async function context(auth: AuthContext, q: ReportQuery) {
  const t = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true, baseCurrency: true, name: true },
  });
  return {
    company: t.name,
    timeZone: t.timezone,
    currency: t.baseCurrency,
    decimals: currencyDecimals(t.baseCurrency),
    from: dayStart(q.from, t.timezone),
    to: dayStart(nextDay(q.to), t.timezone),
    meta: {
      timeZone: t.timezone,
      currency: t.baseCurrency,
      from: q.from,
      to: q.to,
      generatedAt: new Date().toISOString(),
    },
  };
}

/** Jobs the person may report on, with the report's filters. */
function jobFilter(auth: AuthContext, q: ReportQuery): Prisma.JobWhereInput {
  const statuses = q.status?.split(',').filter(Boolean);
  return {
    tenantId: auth.tenantId,
    ...(auth.branchIds ? { branchId: { in: [...auth.branchIds] } } : {}),
    ...(q.branchId ? { branchId: q.branchId } : {}),
    ...(q.jobTypeId ? { jobTypeId: q.jobTypeId } : {}),
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(statuses?.length ? { status: { in: statuses as never } } : {}),
    ...(q.assigneeId
      ? { assignments: { some: { userId: q.assigneeId, assignmentStatus: { not: 'REMOVED' } } } }
      : {}),
  };
}

const inRange = (from: Date, to: Date) => ({ gte: from, lt: to });

// ---------------------------------------------------------------------------
// Operations: jobs by status, completion time, overdue, rework, workload
// ---------------------------------------------------------------------------

export async function operations(auth: AuthContext, q: ReportQuery) {
  const c = await context(auth, q);
  const base = jobFilter(auth, q);
  const inPeriod: Prisma.JobWhereInput = {
    AND: [
      base,
      { OR: [{ scheduledStart: inRange(c.from, c.to) }, { createdAt: inRange(c.from, c.to) }] },
    ],
  };
  const r = await withTenant(auth.tenantId, async (tx) => {
    const [byStatus, completed, overdue, reworkNow, rejections, assignments] = await Promise.all([
      tx.job.groupBy({ by: ['status'], where: inPeriod, _count: { _all: true } }),
      tx.job.findMany({
        where: { AND: [base, { completedAt: inRange(c.from, c.to) }] },
        select: { startedAt: true, completedAt: true },
      }),
      tx.job.findMany({
        where: {
          AND: [
            base,
            { status: { in: [...SCHEDULED_WORK_STATUSES] }, scheduledEnd: { lt: new Date() } },
          ],
        },
        select: { id: true, jobNumber: true, title: true, scheduledEnd: true, status: true },
        orderBy: { scheduledEnd: 'asc' },
        take: 50,
      }),
      tx.job.count({ where: { AND: [base, { status: 'REWORK_REQUIRED' }] } }),
      tx.approval.count({
        where: { status: 'REJECTED', decidedAt: inRange(c.from, c.to), job: base },
      }),
      tx.jobAssignment.findMany({
        where: {
          assignmentStatus: { not: 'REMOVED' },
          job: { AND: [base, { scheduledStart: inRange(c.from, c.to) }] },
        },
        select: {
          userId: true,
          job: { select: { scheduledStart: true, scheduledEnd: true, status: true } },
        },
      }),
    ]);
    return { byStatus, completed, overdue, reworkNow, rejections, assignments };
  });
  {
    const { byStatus, completed, overdue, reworkNow, rejections, assignments } = r;
    const durations = completed
      .filter((j) => j.startedAt && j.completedAt)
      .map((j) => (j.completedAt!.getTime() - j.startedAt!.getTime()) / 3_600_000);
    const people = await prisma.user.findMany({
      where: { id: { in: [...new Set(assignments.map((a) => a.userId))] } },
      select: { id: true, name: true },
    });
    const workload = people
      .map((p) => {
        const mine = assignments.filter((a) => a.userId === p.id);
        return {
          userId: p.id,
          name: p.name,
          jobs: mine.length,
          completed: mine.filter((a) => a.job.status === 'COMPLETED' || a.job.status === 'ARCHIVED')
            .length,
          scheduledHours:
            Math.round(
              mine.reduce(
                (s, a) =>
                  s +
                  ((a.job.scheduledEnd?.getTime() ?? 0) - (a.job.scheduledStart?.getTime() ?? 0)),
                0,
              ) / 360_000,
            ) / 10,
        };
      })
      .sort((a, b) => b.jobs - a.jobs);
    return {
      meta: c.meta,
      jobsByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      completed: completed.length,
      averageCompletionHours: durations.length
        ? Math.round((durations.reduce((s, d) => s + d, 0) / durations.length) * 10) / 10
        : null,
      overdue: overdue.map((j) => ({
        id: j.id,
        number: formatJobNumber(j.jobNumber),
        title: j.title,
        status: j.status,
        scheduledEnd: j.scheduledEnd!.toISOString(),
      })),
      rework: { now: reworkNow, rejectionsInPeriod: rejections },
      workload,
    };
  }
}

// ---------------------------------------------------------------------------
// Quality: approval outcomes, rejection reasons, missing evidence
// ---------------------------------------------------------------------------

export async function quality(auth: AuthContext, q: ReportQuery) {
  const c = await context(auth, q);
  const base = jobFilter(auth, q);
  return withTenant(auth.tenantId, async (tx) => {
    const decided = await tx.approval.findMany({
      where: { decidedAt: inRange(c.from, c.to), status: { not: 'CANCELLED' }, job: base },
      select: {
        status: true,
        comment: true,
        overrideReason: true,
        approverType: true,
        decidedAt: true,
        job: { select: { jobNumber: true, title: true } },
      },
      orderBy: { decidedAt: 'desc' },
    });
    const jobIds = (await tx.job.findMany({ where: base, select: { id: true } })).map((j) => j.id);
    const [overrides, completedNoEvidence, evidenceCount] = await Promise.all([
      tx.activityEvent.count({
        where: {
          action: 'job.requirements_overridden',
          occurredAt: inRange(c.from, c.to),
          entityId: { in: jobIds },
        },
      }),
      tx.job.count({
        where: {
          AND: [
            base,
            { completedAt: inRange(c.from, c.to) },
            { evidence: { none: { status: 'AVAILABLE', deletedAt: null } } },
          ],
        },
      }),
      tx.evidenceFile.count({
        where: { status: 'AVAILABLE', receivedAt: inRange(c.from, c.to), job: base },
      }),
    ]);
    const count = (s: string) => decided.filter((d) => d.status === s).length;
    return {
      meta: c.meta,
      approvals: {
        approved: count('APPROVED'),
        rejected: count('REJECTED'),
        overridden:
          count('OVERRIDDEN') +
          decided.filter((d) => d.status === 'REJECTED' && d.overrideReason).length,
        clarificationRequested: count('CLARIFICATION_REQUESTED'),
      },
      rejectionReasons: decided
        .filter((d) => d.status === 'REJECTED')
        .slice(0, 50)
        .map((d) => ({
          job: `${formatJobNumber(d.job.jobNumber)} ${d.job.title}`,
          by: d.approverType,
          reason: d.overrideReason ?? d.comment,
          decidedAt: d.decidedAt!.toISOString(),
        })),
      missingEvidence: {
        submittedWithOverride: overrides,
        completedWithoutEvidence: completedNoEvidence,
      },
      evidenceReceived: evidenceCount,
    };
  });
}

// ---------------------------------------------------------------------------
// Finance: quoted, invoiced, collected, outstanding, expenses, job margin
// ---------------------------------------------------------------------------

function invoiceFilter(
  auth: AuthContext,
  q: ReportQuery,
  currency: string,
): Prisma.InvoiceWhereInput {
  return {
    tenantId: auth.tenantId,
    currency,
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(auth.branchIds || q.branchId
      ? { job: { branchId: { in: q.branchId ? [q.branchId] : [...auth.branchIds!] } } }
      : {}),
  };
}

export async function financial(auth: AuthContext, q: ReportQuery) {
  const c = await context(auth, q);
  const inv = invoiceFilter(auth, q, c.currency);
  return withTenant(auth.tenantId, async (tx) => {
    const [quotes, issued, payments, open, expenses] = await Promise.all([
      auth.branchIds
        ? Promise.resolve([])
        : tx.quote.findMany({
            where: {
              tenantId: auth.tenantId,
              currency: c.currency,
              createdAt: inRange(c.from, c.to),
              ...(q.customerId ? { customerId: q.customerId } : {}),
            },
            select: { status: true, total: true },
          }),
      tx.invoice.findMany({
        where: { AND: [inv, { issuedAt: inRange(c.from, c.to) }, { status: { not: 'VOID' } }] },
        select: {
          id: true,
          total: true,
          jobId: true,
          job: { select: { jobNumber: true, title: true } },
        },
      }),
      tx.payment.findMany({
        where: { paidAt: inRange(c.from, c.to), invoice: inv },
        select: { amount: true },
      }),
      tx.invoice.findMany({
        where: { AND: [inv, { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }] },
        select: { balanceDue: true },
      }),
      tx.expense.findMany({
        where: {
          tenantId: auth.tenantId,
          currency: c.currency,
          status: 'APPROVED',
          occurredAt: inRange(c.from, c.to),
          ...(auth.branchIds ? { job: { branchId: { in: [...auth.branchIds] } } } : {}),
        },
        select: { amount: true, jobId: true },
      }),
    ]);
    const sum = (xs: { toString(): string }[]) =>
      sumMoney(
        xs.map((x) => x.toString()),
        c.decimals,
      );
    const margins = new Map<string, { job: string; invoiced: string[]; costs: string[] }>();
    for (const i of issued) {
      if (!i.jobId || !i.job) continue;
      const m = margins.get(i.jobId) ?? {
        job: `${formatJobNumber(i.job.jobNumber)} ${i.job.title}`,
        invoiced: [],
        costs: [],
      };
      m.invoiced.push(i.total.toString());
      margins.set(i.jobId, m);
    }
    for (const e of expenses) {
      const m = e.jobId ? margins.get(e.jobId) : undefined;
      if (m) m.costs.push(e.amount.toString());
    }
    const jobMargins = [...margins.values()].map((m) => {
      const invoiced = sumMoney(m.invoiced, c.decimals);
      const costs = sumMoney(m.costs, c.decimals);
      return { job: m.job, invoiced, costs, margin: sumMoney([invoiced, `-${costs}`], c.decimals) };
    });
    return {
      meta: c.meta,
      quotes: {
        count: quotes.length,
        total: sum(quotes.map((x) => x.total)),
        accepted: sum(
          quotes
            .filter((x) => x.status === 'ACCEPTED' || x.status === 'CONVERTED')
            .map((x) => x.total),
        ),
      },
      invoiced: sum(issued.map((i) => i.total)),
      collected: sum(payments.map((p) => p.amount)),
      outstanding: sum(open.map((i) => i.balanceDue)),
      expenses: sum(expenses.map((e) => e.amount)),
      grossMargin: sumMoney(
        [
          sum(issued.filter((i) => i.jobId).map((i) => i.total)),
          `-${sum(expenses.filter((e) => e.jobId && margins.has(e.jobId)).map((e) => e.amount))}`,
        ],
        c.decimals,
      ),
      jobMargins: jobMargins.slice(0, 50),
      note: 'Amounts are in the company currency; documents in other currencies are not included.',
    };
  });
}

// ---------------------------------------------------------------------------
// Receivables: who owes what, by age
// ---------------------------------------------------------------------------

export async function receivables(auth: AuthContext, q: ReportQuery) {
  const c = await context(auth, q);
  const inv = invoiceFilter(auth, q, c.currency);
  return withTenant(auth.tenantId, async (tx) => {
    const open = await tx.invoice.findMany({
      where: { AND: [inv, { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }] },
      select: {
        id: true,
        invoiceNumber: true,
        balanceDue: true,
        dueAt: true,
        customer: { select: { id: true, name: true } },
      },
      orderBy: { dueAt: 'asc' },
    });
    const now = Date.now();
    const bucket = (due: Date | null) => {
      const days = due ? Math.floor((now - due.getTime()) / 86_400_000) : 0;
      return days <= 0
        ? 'current'
        : days <= 30
          ? 'd1_30'
          : days <= 60
            ? 'd31_60'
            : days <= 90
              ? 'd61_90'
              : 'd90_plus';
    };
    const byCustomer = new Map<string, { customer: string; buckets: Record<string, string[]> }>();
    for (const i of open) {
      const row = byCustomer.get(i.customer.id) ?? { customer: i.customer.name, buckets: {} };
      (row.buckets[bucket(i.dueAt)] ??= []).push(i.balanceDue.toString());
      byCustomer.set(i.customer.id, row);
    }
    const amount = (r: { buckets: Record<string, string[]> }, k: string) =>
      sumMoney(r.buckets[k] ?? [], c.decimals);
    const customers = [...byCustomer.values()].map((r) => ({
      customer: r.customer,
      current: amount(r, 'current'),
      d1_30: amount(r, 'd1_30'),
      d31_60: amount(r, 'd31_60'),
      d61_90: amount(r, 'd61_90'),
      d90_plus: amount(r, 'd90_plus'),
      total: sumMoney(Object.values(r.buckets).flat(), c.decimals),
    }));
    return {
      meta: c.meta,
      total: sumMoney(
        open.map((i) => i.balanceDue.toString()),
        c.decimals,
      ),
      overdue: sumMoney(
        open.filter((i) => bucket(i.dueAt) !== 'current').map((i) => i.balanceDue.toString()),
        c.decimals,
      ),
      customers: customers.sort((a, b) => Number(b.total) - Number(a.total)),
      invoices: open.slice(0, 100).map((i) => ({
        id: i.id,
        number: formatInvoiceNumber(i.invoiceNumber),
        customer: i.customer.name,
        balanceDue: roundMoney(i.balanceDue.toString(), c.decimals),
        dueAt: i.dueAt?.toISOString().slice(0, 10) ?? null,
        ageBucket: bucket(i.dueAt),
      })),
    };
  });
}

// ---------------------------------------------------------------------------
// Company overview (spec §5: KPIs, pipeline, overdue, approvals, receivables)
// ---------------------------------------------------------------------------

export async function overview(auth: AuthContext) {
  const today = new Date().toISOString().slice(0, 10);
  const q = { from: today, to: today, format: 'json' as const };
  const c = await context(auth, q);
  const base = jobFilter(auth, q);
  const canSeeMoney = auth.permissions.has('invoice.read') || auth.permissions.has('report.read');
  const data = await withTenant(auth.tenantId, async (tx) => {
    const [byStatus, today, overdue, approvals, open] = await Promise.all([
      tx.job.groupBy({
        by: ['status'],
        where: { AND: [base, { status: { notIn: ['ARCHIVED', 'CANCELLED'] } }] },
        _count: { _all: true },
      }),
      tx.job.count({ where: { AND: [base, { scheduledStart: inRange(c.from, c.to) }] } }),
      tx.job.count({
        where: {
          AND: [
            base,
            { status: { in: [...SCHEDULED_WORK_STATUSES] }, scheduledEnd: { lt: new Date() } },
          ],
        },
      }),
      tx.approval.count({
        where: { status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] }, job: base },
      }),
      canSeeMoney
        ? tx.invoice.findMany({
            where: {
              AND: [
                invoiceFilter(auth, q, c.currency),
                { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
              ],
            },
            select: { balanceDue: true, dueAt: true },
          })
        : Promise.resolve(null),
    ]);
    return { byStatus, today, overdue, approvals, open };
  });
  const now = new Date();
  return {
    meta: c.meta,
    pipeline: Object.fromEntries(data.byStatus.map((s) => [s.status, s._count._all])),
    jobsToday: data.today,
    overdueJobs: data.overdue,
    pendingApprovals: data.approvals,
    receivables: data.open
      ? {
          outstanding: sumMoney(
            data.open.map((i) => i.balanceDue.toString()),
            c.decimals,
          ),
          overdue: sumMoney(
            data.open.filter((i) => i.dueAt && i.dueAt < now).map((i) => i.balanceDue.toString()),
            c.decimals,
          ),
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// CSV (report.export only)
// ---------------------------------------------------------------------------

type Table = { title: string; columns: string[]; rows: unknown[][] };

/** A CSV with the report's facts on top: time zone, currency, range, generated at. */
export function toCsv(name: string, meta: Record<string, string>, tables: Table[]) {
  const lines: string[] = [
    [csvCell('Report'), csvCell(name)].join(','),
    ...Object.entries(meta).map(([k, v]) => [csvCell(k), csvCell(v)].join(',')),
  ];
  for (const t of tables) {
    lines.push('', csvCell(t.title), t.columns.map(csvCell).join(','));
    for (const r of t.rows) lines.push(r.map(csvCell).join(','));
  }
  // Byte-order mark first, so spreadsheet apps read Tamil and other scripts correctly.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function tablesFor(name: string, r: Record<string, unknown>): Table[] {
  switch (name) {
    case 'operations': {
      const o = r as Awaited<ReturnType<typeof operations>>;
      return [
        {
          title: 'Jobs by status',
          columns: ['Status', 'Jobs'],
          rows: Object.entries(o.jobsByStatus),
        },
        {
          title: 'Overdue jobs',
          columns: ['Job', 'Title', 'Status', 'Scheduled end'],
          rows: o.overdue.map((j) => [j.number, j.title, j.status, j.scheduledEnd]),
        },
        {
          title: 'Workload',
          columns: ['Person', 'Jobs', 'Completed', 'Scheduled hours'],
          rows: o.workload.map((w) => [w.name, w.jobs, w.completed, w.scheduledHours]),
        },
      ];
    }
    case 'quality': {
      const o = r as Awaited<ReturnType<typeof quality>>;
      return [
        {
          title: 'Approval outcomes',
          columns: ['Outcome', 'Count'],
          rows: Object.entries(o.approvals),
        },
        {
          title: 'Rejection reasons',
          columns: ['Job', 'By', 'Reason', 'Decided at'],
          rows: o.rejectionReasons.map((x) => [x.job, x.by, x.reason, x.decidedAt]),
        },
      ];
    }
    case 'financial': {
      const o = r as Awaited<ReturnType<typeof financial>>;
      return [
        {
          title: 'Summary',
          columns: ['Measure', 'Amount'],
          rows: [
            ['Quoted', o.quotes.total],
            ['Invoiced', o.invoiced],
            ['Collected', o.collected],
            ['Outstanding', o.outstanding],
            ['Expenses', o.expenses],
            ['Gross margin', o.grossMargin],
          ],
        },
        {
          title: 'Job margins',
          columns: ['Job', 'Invoiced', 'Costs', 'Margin'],
          rows: o.jobMargins.map((m) => [m.job, m.invoiced, m.costs, m.margin]),
        },
      ];
    }
    default: {
      const o = r as Awaited<ReturnType<typeof receivables>>;
      return [
        {
          title: 'By customer',
          columns: [
            'Customer',
            'Not yet due',
            '1-30 days',
            '31-60 days',
            '61-90 days',
            'Over 90 days',
            'Total',
          ],
          rows: o.customers.map((x) => [
            x.customer,
            x.current,
            x.d1_30,
            x.d31_60,
            x.d61_90,
            x.d90_plus,
            x.total,
          ]),
        },
      ];
    }
  }
}

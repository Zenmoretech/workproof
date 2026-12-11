import { Prisma, withTenant, type TenantTx } from '@workproof/db';
import type { CreateProjectInput, UpdateProjectInput } from '@workproof/shared';
import { assertOneUpdated, assertVersion } from '../../common/concurrency';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { activeCustomer, companyCurrency, money, type Ctx } from '../invoices/documents';
import { jobScope } from '../jobs/jobs.policy';

/**
 * Projects (spec §5 /app/projects, §9 construction: project, milestone): a named
 * piece of work for one customer that groups its jobs, with dates, a status and
 * an optional budget compared against what was invoiced and spent.
 */

const formatProjectNumber = (n: number) => `P-${n}`;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (v: string | null | undefined) =>
  v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null;

const include = {
  customer: { select: { id: true, name: true } },
  site: { select: { id: true, label: true, address: true } },
} as const;
type Row = Prisma.ProjectGetPayload<{ include: typeof include }>;

function toDto(p: Row) {
  return {
    id: p.id,
    number: formatProjectNumber(p.projectNumber),
    name: p.name,
    description: p.description,
    status: p.status,
    customer: p.customer,
    site: p.site,
    startDate: day(p.startDate),
    endDate: day(p.endDate),
    budget: p.budget === null ? null : money(p.budget, p.currency),
    currency: p.currency,
    /** Send back with an edit: refused if someone else changed the project since. */
    version: p.version,
    createdAt: p.createdAt.toISOString(),
  };
}

function audit(
  tx: TenantTx,
  { auth, requestId }: Ctx,
  e: { entityId: string; action: string; before?: object; after?: object },
) {
  return recordActivity(tx, {
    tenantId: auth.tenantId,
    actorId: auth.userId,
    requestId,
    entityType: 'project',
    ...e,
  });
}

async function load(tx: TenantTx, id: string) {
  const p = await tx.project.findUnique({ where: { id }, include });
  if (!p) throw AppError.notFound('Project');
  return p;
}

async function assertSite(tx: TenantTx, siteId: string, customerId: string) {
  const site = await tx.customerSite.findUnique({ where: { id: siteId } });
  if (!site || site.customerId !== customerId || site.status !== 'ACTIVE') {
    throw new AppError('VALIDATION_ERROR', 'Choose one of this customer’s active sites.', [
      { field: 'siteId', issue: 'site_invalid' },
    ]);
  }
}

async function nextProjectNumber(tx: TenantTx, tenantId: string) {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    UPDATE "tenants" SET "project_sequence" = "project_sequence" + 1 WHERE "id" = ${tenantId}::uuid
    RETURNING "project_sequence" AS n`;
  return rows[0]!.n;
}

export async function list(
  auth: AuthContext,
  q: { status?: string; customerId?: string; q?: string; limit: number },
) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.project.findMany({
      where: {
        ...(q.status ? { status: q.status as never } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}),
      },
      include,
      orderBy: [{ status: 'asc' }, { projectNumber: 'desc' }],
      take: q.limit,
    });
    // Job counts only over jobs this person may see.
    const counts = rows.length
      ? await tx.job.groupBy({
          by: ['projectId', 'status'],
          where: { AND: [jobScope(auth), { projectId: { in: rows.map((r) => r.id) } }] },
          _count: { _all: true },
        })
      : [];
    return rows.map((r) => {
      const mine = counts.filter((c) => c.projectId === r.id);
      const total = mine.reduce((n, c) => n + c._count._all, 0);
      const done = mine
        .filter((c) => c.status === 'COMPLETED' || c.status === 'ARCHIVED')
        .reduce((n, c) => n + c._count._all, 0);
      return { ...toDto(r), jobs: { total, completed: done } };
    });
  });
}

/** One project with its jobs and, for finance users, money against the budget. */
export async function get(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const p = await load(tx, id);
    const jobs = await tx.job.findMany({
      where: { AND: [jobScope(auth), { projectId: id }] },
      select: {
        id: true,
        jobNumber: true,
        title: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
      },
      orderBy: [{ scheduledStart: { sort: 'asc', nulls: 'last' } }, { jobNumber: 'asc' }],
    });
    let finance = null;
    if (auth.permissions.has('invoice.read') || auth.permissions.has('invoice.issue')) {
      const [invoiced, spent] = await Promise.all([
        tx.invoice.aggregate({
          where: { job: { projectId: id }, status: { not: 'VOID' }, issuedAt: { not: null } },
          _sum: { total: true, amountPaid: true },
        }),
        tx.expense.aggregate({
          where: { job: { projectId: id }, status: 'APPROVED' },
          _sum: { amount: true },
        }),
      ]);
      const inv = invoiced._sum.total ?? new Prisma.Decimal(0);
      const exp = spent._sum.amount ?? new Prisma.Decimal(0);
      finance = {
        invoiced: money(inv, p.currency),
        collected: money(invoiced._sum.amountPaid ?? 0, p.currency),
        expenses: money(exp, p.currency),
        margin: money(inv.minus(exp), p.currency),
        /** Budget left after approved expenses; null when no budget is set. */
        budgetLeft: p.budget === null ? null : money(p.budget.minus(exp), p.currency),
      };
    }
    return {
      ...toDto(p),
      jobs: jobs.map((j) => ({
        id: j.id,
        number: `J-${j.jobNumber}`,
        title: j.title,
        status: j.status,
        scheduledStart: j.scheduledStart?.toISOString() ?? null,
        scheduledEnd: j.scheduledEnd?.toISOString() ?? null,
      })),
      finance,
    };
  });
}

export async function create(ctx: Ctx, input: CreateProjectInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    const customer = await activeCustomer(tx, input.customerId);
    if (input.siteId) await assertSite(tx, input.siteId, customer.id);
    const p = await tx.project.create({
      data: {
        tenantId: auth.tenantId,
        projectNumber: await nextProjectNumber(tx, auth.tenantId),
        customerId: customer.id,
        siteId: input.siteId ?? null,
        name: input.name,
        description: input.description ?? null,
        status: input.status ?? 'PLANNED',
        startDate: toDate(input.startDate) ?? null,
        endDate: toDate(input.endDate) ?? null,
        budget: input.budget ?? null,
        currency: await companyCurrency(tx, auth.tenantId),
        createdBy: auth.userId,
      },
      include,
    });
    await audit(tx, ctx, {
      entityId: p.id,
      action: 'project.created',
      after: { name: p.name, number: formatProjectNumber(p.projectNumber) },
    });
    return toDto(p);
  });
}

export async function update(ctx: Ctx, id: string, input: UpdateProjectInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    const p = await load(tx, id);
    assertVersion(input.version, p.version);
    if (input.siteId) await assertSite(tx, input.siteId, p.customerId);
    const start = toDate(input.startDate) === undefined ? p.startDate : toDate(input.startDate)!;
    const end = toDate(input.endDate) === undefined ? p.endDate : toDate(input.endDate)!;
    if (start && end && end < start) {
      throw new AppError('VALIDATION_ERROR', 'The end date is before the start date.', [
        { field: 'endDate', issue: 'date_order' },
      ]);
    }
    const { count } = await tx.project.updateMany({
      where: { id, version: p.version },
      data: {
        ...(input.siteId !== undefined ? { siteId: input.siteId } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.startDate !== undefined ? { startDate: toDate(input.startDate) } : {}),
        ...(input.endDate !== undefined ? { endDate: toDate(input.endDate) } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        version: { increment: 1 },
      },
    });
    assertOneUpdated(count);
    const after = await load(tx, id);
    await audit(tx, ctx, {
      entityId: id,
      action:
        input.status && input.status !== p.status ? 'project.status_changed' : 'project.updated',
      before: input.status && input.status !== p.status ? { status: p.status } : undefined,
      after: {
        ...(input.status && input.status !== p.status ? { status: input.status } : {}),
        fields: Object.keys(input).filter((k) => k !== 'version'),
      },
    });
    return toDto(after);
  });
}

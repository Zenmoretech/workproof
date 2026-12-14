import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  isPermission,
  type CreateRecurringJobInput,
  type Permission,
  type UpdateRecurringJobInput,
} from '@workproof/shared';
import { assertOneUpdated, assertVersion } from '../../common/concurrency';
import { addDays, dayIn, zonedInstant } from '../../common/dates';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { logger } from '../../common/logger';
import type { AuthContext } from '../../types/express';
import * as jobs from '../jobs/jobs.service';

/**
 * Recurring jobs and service plans (spec §4 Release 1.1, §1 "cleaning companies
 * managing recurring visits"). A plan repeats every N weeks on chosen days, or
 * every N months on a day. Visits are created HORIZON_DAYS ahead through the
 * normal job creation, acting as the person who set the plan up, so every rule,
 * the audit trail and the assignment notifications apply. Created visits then
 * live on their own: editing the plan changes only visits not created yet.
 */
export const HORIZON_DAYS = 14;

type Ctx = { auth: AuthContext; requestId: string };
type Row = Prisma.RecurringJobGetPayload<{
  include: {
    customer: { select: { id: true; name: true } };
    site: { select: { id: true; label: true; address: true } };
    jobType: { select: { id: true; name: true } };
  };
}>;
const include = {
  customer: { select: { id: true, name: true } },
  site: { select: { id: true, label: true, address: true } },
  jobType: { select: { id: true, name: true } },
} as const;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (v: string) => new Date(`${v}T00:00:00Z`);

/** ISO weekday of a calendar day: 1 = Monday … 7 = Sunday. */
const weekday = (d: string) => {
  const w = new Date(`${d}T12:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
};
const mondayOf = (d: string) => addDays(d, 1 - weekday(d));
const monthIndex = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;

/** Whether the plan has a visit on this calendar day. */
export function occursOn(
  plan: {
    frequency: 'WEEKLY' | 'MONTHLY';
    interval: number;
    weekdays: number[];
    dayOfMonth: number | null;
    startsOn: string;
    endsOn: string | null;
  },
  d: string,
) {
  if (d < plan.startsOn || (plan.endsOn && d > plan.endsOn)) return false;
  if (plan.frequency === 'WEEKLY') {
    if (!plan.weekdays.includes(weekday(d))) return false;
    const weeks = Math.round(
      (asDate(mondayOf(d)).getTime() - asDate(mondayOf(plan.startsOn)).getTime()) /
        (7 * 86_400_000),
    );
    return weeks % plan.interval === 0;
  }
  if (Number(d.slice(8, 10)) !== plan.dayOfMonth) return false;
  return (monthIndex(d) - monthIndex(plan.startsOn)) % plan.interval === 0;
}

/** The plan's visit days from `from` to `to` (inclusive). */
export function occurrences(plan: Parameters<typeof occursOn>[0], from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) {
    if (occursOn(plan, d)) out.push(d);
  }
  return out;
}

const facts = (p: Row) => ({
  frequency: p.frequency,
  interval: p.interval,
  weekdays: p.weekdays,
  dayOfMonth: p.dayOfMonth,
  startsOn: day(p.startsOn)!,
  endsOn: day(p.endsOn),
});

async function names(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

function toDto(p: Row, who: Map<string, string>, today: string) {
  const f = facts(p);
  return {
    id: p.id,
    title: p.title,
    instructions: p.instructions,
    priority: p.priority,
    customer: p.customer,
    site: p.site,
    jobType: p.jobType,
    tasks: p.tasks,
    assignees: p.assigneeIds.map((id) => ({ id, name: who.get(id) ?? null })),
    ...f,
    startTime: p.startTime,
    durationMinutes: p.durationMinutes,
    active: p.active,
    generatedUntil: day(p.generatedUntil),
    /** The next few visit days (already created or still to come). */
    nextVisits: p.active ? occurrences(f, today, addDays(today, 120)).slice(0, 5) : [],
    version: p.version,
    createdAt: p.createdAt.toISOString(),
  };
}

async function timeZoneOf(tenantId: string) {
  const t = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { timezone: true },
  });
  return t.timezone;
}

function audit(tx: TenantTx, { auth, requestId }: Ctx, id: string, action: string, after?: object) {
  return recordActivity(tx, {
    tenantId: auth.tenantId,
    actorId: auth.userId,
    requestId,
    entityType: 'service_plan',
    entityId: id,
    action,
    after,
  });
}

// ---------------------------------------------------------------------------
// Read, create, change
// ---------------------------------------------------------------------------

export async function list(auth: AuthContext) {
  const tz = await timeZoneOf(auth.tenantId);
  const rows = await withTenant(auth.tenantId, (tx) =>
    tx.recurringJob.findMany({
      include,
      orderBy: [{ active: 'desc' }, { title: 'asc' }],
      take: 200,
    }),
  );
  const who = await names([...new Set(rows.flatMap((r) => r.assigneeIds))]);
  const today = dayIn(new Date(), tz);
  return rows.map((r) => toDto(r, who, today));
}

export async function get(auth: AuthContext, id: string) {
  const tz = await timeZoneOf(auth.tenantId);
  const { row, visits } = await withTenant(auth.tenantId, async (tx) => {
    const row = await tx.recurringJob.findUnique({ where: { id }, include });
    if (!row) throw AppError.notFound('Service plan');
    const visits = await tx.job.findMany({
      where: { recurringJobId: id },
      select: { id: true, jobNumber: true, title: true, status: true, scheduledStart: true },
      orderBy: { scheduledStart: 'desc' },
      take: 20,
    });
    return { row, visits };
  });
  const who = await names(row.assigneeIds);
  return {
    ...toDto(row, who, dayIn(new Date(), tz)),
    visits: visits.map((v) => ({
      id: v.id,
      number: `J-${v.jobNumber}`,
      title: v.title,
      status: v.status,
      scheduledStart: v.scheduledStart?.toISOString() ?? null,
    })),
  };
}

export async function create(ctx: Ctx, input: CreateRecurringJobInput) {
  const { auth } = ctx;
  if (input.assigneeIds?.length) {
    if (!auth.permissions.has('job.assign')) throw AppError.forbidden();
    await jobs.assertAssignable(auth.tenantId, input.assigneeIds, null);
  }
  const id = await withTenant(auth.tenantId, async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer || customer.status !== 'ACTIVE' || customer.anonymizedAt) {
      throw new AppError('VALIDATION_ERROR', 'Choose an active customer.', [
        { field: 'customerId', issue: 'customer_inactive' },
      ]);
    }
    if (input.siteId) {
      const site = await tx.customerSite.findUnique({ where: { id: input.siteId } });
      if (!site || site.customerId !== customer.id || site.status !== 'ACTIVE') {
        throw new AppError('VALIDATION_ERROR', 'Choose one of this customer’s active sites.', [
          { field: 'siteId', issue: 'site_invalid' },
        ]);
      }
    }
    if (input.jobTypeId) {
      const type = await tx.jobType.findUnique({ where: { id: input.jobTypeId } });
      if (!type || type.status !== 'ACTIVE') {
        throw new AppError('VALIDATION_ERROR', 'Choose an active job type.', [
          { field: 'jobTypeId', issue: 'job_type_invalid' },
        ]);
      }
    }
    const row = await tx.recurringJob.create({
      data: {
        tenantId: auth.tenantId,
        customerId: customer.id,
        siteId: input.siteId ?? null,
        jobTypeId: input.jobTypeId ?? null,
        title: input.title,
        instructions: input.instructions ?? null,
        priority: input.priority ?? 'NORMAL',
        tasks: input.tasks ?? [],
        assigneeIds: [...new Set(input.assigneeIds ?? [])],
        frequency: input.frequency,
        interval: input.interval,
        weekdays: input.frequency === 'WEEKLY' ? [...new Set(input.weekdays ?? [])].sort() : [],
        dayOfMonth: input.frequency === 'MONTHLY' ? (input.dayOfMonth ?? null) : null,
        startTime: input.startTime,
        durationMinutes: input.durationMinutes,
        startsOn: asDate(input.startsOn),
        endsOn: input.endsOn ? asDate(input.endsOn) : null,
        createdBy: auth.userId,
      },
    });
    await audit(tx, ctx, row.id, 'service_plan.created', {
      title: row.title,
      frequency: row.frequency,
      interval: row.interval,
    });
    return row.id;
  });
  await generatePlan(auth.tenantId, id);
  return get(auth, id);
}

export async function update(ctx: Ctx, id: string, input: UpdateRecurringJobInput) {
  const { auth } = ctx;
  if (input.assigneeIds?.length) {
    if (!auth.permissions.has('job.assign')) throw AppError.forbidden();
    await jobs.assertAssignable(auth.tenantId, input.assigneeIds, null);
  }
  await withTenant(auth.tenantId, async (tx) => {
    const p = await tx.recurringJob.findUnique({ where: { id } });
    if (!p) throw AppError.notFound('Service plan');
    assertVersion(input.version, p.version);
    if (input.endsOn && input.endsOn < day(p.startsOn)!) {
      throw new AppError('VALIDATION_ERROR', 'The end date is before the start date.', [
        { field: 'endsOn', issue: 'date_order' },
      ]);
    }
    const { version: _v, endsOn, assigneeIds, ...rest } = input;
    const { count } = await tx.recurringJob.updateMany({
      where: { id, version: p.version },
      data: {
        ...rest,
        ...(assigneeIds ? { assigneeIds: [...new Set(assigneeIds)] } : {}),
        ...(endsOn !== undefined ? { endsOn: endsOn ? asDate(endsOn) : null } : {}),
        version: { increment: 1 },
      },
    });
    assertOneUpdated(count);
    await audit(
      tx,
      ctx,
      id,
      input.active === false
        ? 'service_plan.paused'
        : input.active === true && !p.active
          ? 'service_plan.resumed'
          : 'service_plan.updated',
      { fields: Object.keys(input).filter((k) => k !== 'version') },
    );
  });
  if (input.active !== false) await generatePlan(auth.tenantId, id);
  return get(auth, id);
}

// ---------------------------------------------------------------------------
// Making the visits
// ---------------------------------------------------------------------------

/** Acting as the plan's creator, with their current rights; null when they can no longer create jobs. */
async function actingAs(tenantId: string, userId: string | null): Promise<AuthContext | null> {
  if (!userId) return null;
  const m = await prisma.membership.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!m || m.status !== 'ACTIVE') return null;
  const permissions = new Set<Permission>(
    m.role.permissions.map((rp) => rp.permission.key).filter(isPermission),
  );
  if (!permissions.has('job.create')) return null;
  return {
    userId,
    sessionId: 'service-plan',
    tenantId,
    membershipId: m.id,
    roleKey: m.role.key,
    permissions,
    branchIds: m.branchId ? [m.branchId] : null,
    customerId: null,
  };
}

/**
 * Creates the plan's visits up to HORIZON_DAYS ahead. Safe to run more than once
 * and from several servers: each run first claims the days it will create.
 * Returns how many visits it created.
 */
export async function generatePlan(tenantId: string, planId: string, now = new Date()) {
  const tz = await timeZoneOf(tenantId);
  const plan = await withTenant(tenantId, (tx) =>
    tx.recurringJob.findUnique({ where: { id: planId } }),
  );
  if (!plan || !plan.active) return 0;
  const today = dayIn(now, tz);
  const start = [
    day(plan.startsOn)!,
    plan.generatedUntil ? addDays(day(plan.generatedUntil)!, 1) : '',
    today,
  ]
    .filter(Boolean)
    .sort()
    .at(-1)!;
  const horizon = addDays(today, HORIZON_DAYS);
  const until = plan.endsOn && day(plan.endsOn)! < horizon ? day(plan.endsOn)! : horizon;
  if (start > until) return 0;

  const auth = await actingAs(tenantId, plan.createdBy);
  if (!auth) {
    logger.warn({ tenantId, planId }, 'service plan paused: its creator can no longer create jobs');
    return 0;
  }
  // Claim these days, so a parallel run does not create the same visits.
  const claimed = await withTenant(tenantId, (tx) =>
    tx.recurringJob.updateMany({
      where: { id: planId, generatedUntil: plan.generatedUntil },
      data: { generatedUntil: asDate(until) },
    }),
  );
  if (claimed.count !== 1) return 0;

  const f = {
    frequency: plan.frequency,
    interval: plan.interval,
    weekdays: plan.weekdays,
    dayOfMonth: plan.dayOfMonth,
    startsOn: day(plan.startsOn)!,
    endsOn: day(plan.endsOn),
  };
  let made = 0;
  for (const d of occurrences(f, start, until)) {
    const begin = zonedInstant(d, plan.startTime, tz);
    try {
      const job = (await jobs.create(
        { auth, requestId: `service-plan:${planId}` },
        {
          customerId: plan.customerId,
          siteId: plan.siteId,
          jobTypeId: plan.jobTypeId,
          title: plan.title,
          instructions: plan.instructions,
          priority: plan.priority,
          scheduledStart: begin.toISOString(),
          scheduledEnd: new Date(begin.getTime() + plan.durationMinutes * 60_000).toISOString(),
          assigneeIds: auth.permissions.has('job.assign') ? plan.assigneeIds : [],
          tasks: plan.tasks,
          // Visits follow the agreed plan; any clash is still recorded on the job.
          overrideReason: `Service plan: ${plan.title}`.slice(0, 1000),
        },
        { requireFields: false },
      )) as { id: string };
      await withTenant(tenantId, (tx) =>
        tx.job.update({ where: { id: job.id }, data: { recurringJobId: planId } }),
      );
      made++;
    } catch (err) {
      // A plan limit or an invalid customer stops this run; the sweep tries again later.
      logger.warn(
        { tenantId, planId, day: d, err: (err as Error).message },
        'service plan visit not created',
      );
      await withTenant(tenantId, (tx) =>
        tx.recurringJob.update({
          where: { id: planId },
          data: { generatedUntil: asDate(addDays(d, -1)) },
        }),
      );
      break;
    }
  }
  return made;
}

/** Sweep: every active plan of the company. */
export async function generateDue(tenantId: string, now = new Date()) {
  const plans = await withTenant(tenantId, (tx) =>
    tx.recurringJob.findMany({ where: { active: true }, select: { id: true } }),
  );
  for (const { id } of plans) await generatePlan(tenantId, id, now);
}

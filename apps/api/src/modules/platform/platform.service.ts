import { Prisma, prisma, withTenant } from '@workproof/db';
import type { PlanInput } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { companyModules } from '../../common/middleware/require-module';

/**
 * F16 platform administration (spec §14): separate from company roles, every
 * action recorded in the platform audit log, and no silent access to company
 * data: support access is requested with a reason, approved by a second
 * platform admin, time-limited and logged each time it is used.
 */

export type AdminCtx = { userId: string; requestId: string };

export function platformAudit(
  ctx: AdminCtx,
  e: {
    action: string;
    tenantId?: string | null;
    reason?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
) {
  return prisma.platformAuditEvent.create({
    data: {
      actorId: ctx.userId,
      action: e.action,
      tenantId: e.tenantId ?? null,
      reason: e.reason ?? null,
      metadata: e.metadata,
      requestId: ctx.requestId,
    },
  });
}

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

/** Users, jobs this month and stored evidence bytes for one company. */
export async function usageOf(tenantId: string) {
  const [members, jobs, storage] = await Promise.all([
    prisma.membership.count({ where: { tenantId, status: { in: ['ACTIVE', 'INVITED'] } } }),
    withTenant(tenantId, (tx) => tx.job.count({ where: { createdAt: { gte: monthStart() } } })),
    withTenant(tenantId, (tx) =>
      tx.evidenceFile.aggregate({
        where: { status: 'AVAILABLE', deletedAt: null },
        _sum: { sizeBytes: true },
      }),
    ),
  ]);
  return { users: members, jobsThisMonth: jobs, storageBytes: storage._sum.sizeBytes ?? 0 };
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------

export async function overview() {
  const [byStatus, users, plans] = await Promise.all([
    prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.user.count(),
    prisma.subscription.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  return {
    tenants: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    users,
    subscriptions: Object.fromEntries(plans.map((s) => [s.status, s._count._all])),
  };
}

export async function listTenants(q: { q?: string }) {
  const rows = await prisma.tenant.findMany({
    where: q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {},
    include: tenantInclude,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return Promise.all(rows.map(tenantDto));
}

const tenantInclude = {
  subscription: { include: { plan: { select: { key: true, name: true } } } },
} satisfies Prisma.TenantInclude;

async function tenantDto(t: Prisma.TenantGetPayload<{ include: typeof tenantInclude }>) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    countryCode: t.countryCode,
    status: t.status,
    statusReason: t.statusReason,
    closesAt: t.closesAt?.toISOString() ?? null,
    closedAt: t.closedAt?.toISOString() ?? null,
    legalHoldAt: t.legalHoldAt?.toISOString() ?? null,
    legalHoldReason: t.legalHoldReason,
    createdAt: t.createdAt.toISOString(),
    plan: t.subscription ? { ...t.subscription.plan, status: t.subscription.status } : null,
    usage: await usageOf(t.id),
  };
}

/** One company, as the list shows it. */
async function oneTenant(tenantId: string) {
  return tenantDto(
    await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: tenantInclude }),
  );
}

/** Suspend or reactivate a company, with a reason, recorded on both sides (spec §20). */
export async function setTenantStatus(
  ctx: AdminCtx,
  tenantId: string,
  status: 'ACTIVE' | 'SUSPENDED',
  reason: string,
) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!t) throw AppError.notFound('Company');
  if (t.status === status) return oneTenant(tenantId);
  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      status,
      statusReason: status === 'ACTIVE' ? null : reason,
      // Reopening a closed (or closing) account withdraws the closure.
      ...(status === 'ACTIVE'
        ? { closureRequestedAt: null, closureRequestedBy: null, closesAt: null, closedAt: null }
        : {}),
    },
  });
  if (status === 'SUSPENDED') {
    // Everyone is signed out of that company at once.
    await prisma.session.updateMany({
      where: { activeTenantId: tenantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await platformAudit(ctx, {
    action: status === 'ACTIVE' ? 'tenant.reactivated' : 'tenant.suspended',
    tenantId,
    reason,
  });
  await withTenant(tenantId, (tx) =>
    recordActivity(tx, {
      tenantId,
      actorId: null,
      source: 'platform',
      entityType: 'tenant',
      entityId: tenantId,
      action: status === 'ACTIVE' ? 'tenant.reactivated' : 'tenant.suspended',
      reason,
      requestId: ctx.requestId,
    }),
  );
  // Only the changed company: listing every company here cost hundreds of queries.
  return oneTenant(tenantId);
}

/**
 * Legal hold (spec §7): while on, nothing of the company is deleted
 * automatically: deleted evidence files, provider events, precise locations,
 * customer anonymisation and, once closed, the account itself.
 */
export async function setLegalHold(ctx: AdminCtx, tenantId: string, on: boolean, reason: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!t) throw AppError.notFound('Company');
  if (Boolean(t.legalHoldAt) === on) return oneTenant(tenantId);
  await prisma.tenant.update({
    where: { id: tenantId },
    data: on
      ? { legalHoldAt: new Date(), legalHoldReason: reason }
      : { legalHoldAt: null, legalHoldReason: null },
  });
  const action = on ? 'tenant.legal_hold_on' : 'tenant.legal_hold_off';
  await platformAudit(ctx, { action, tenantId, reason });
  await withTenant(tenantId, (tx) =>
    recordActivity(tx, {
      tenantId,
      actorId: null,
      source: 'platform',
      entityType: 'tenant',
      entityId: tenantId,
      action,
      reason,
      requestId: ctx.requestId,
    }),
  );
  return oneTenant(tenantId);
}

// ---------------------------------------------------------------------------
// Plans and subscriptions
// ---------------------------------------------------------------------------

const planDto = (p: Prisma.PlanGetPayload<object>) => ({
  id: p.id,
  key: p.key,
  name: p.name,
  priceMonthly: p.priceMonthly.toFixed(2),
  currency: p.currency,
  limits: p.limits,
  modules: p.modules,
  active: p.active,
});

export async function listPlans() {
  return (await prisma.plan.findMany({ orderBy: { priceMonthly: 'asc' } })).map(planDto);
}

export async function savePlan(ctx: AdminCtx, input: PlanInput, id?: string) {
  const data = {
    key: input.key,
    name: input.name,
    priceMonthly: input.priceMonthly,
    currency: input.currency,
    limits: input.limits as Prisma.InputJsonValue,
    modules: input.modules,
    active: input.active,
  };
  try {
    const p = id
      ? await prisma.plan.update({ where: { id }, data })
      : await prisma.plan.create({ data });
    await platformAudit(ctx, {
      action: id ? 'plan.updated' : 'plan.created',
      metadata: { key: p.key },
    });
    return planDto(p);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('CONFLICT', 'A plan with this key already exists.', [
        { field: 'key', issue: 'taken' },
      ]);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025')
      throw AppError.notFound('Plan');
    throw err;
  }
}

export async function setSubscription(
  ctx: AdminCtx,
  tenantId: string,
  input: {
    planId: string;
    status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED';
    currentPeriodEnd: string;
  },
) {
  const [t, plan] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.plan.findUnique({ where: { id: input.planId } }),
  ]);
  if (!t) throw AppError.notFound('Company');
  if (!plan) throw AppError.notFound('Plan');
  const end = new Date(input.currentPeriodEnd);
  await prisma.subscription.upsert({
    where: { tenantId },
    update: { planId: plan.id, status: input.status, currentPeriodEnd: end },
    create: {
      tenantId,
      planId: plan.id,
      status: input.status,
      currentPeriodStart: new Date(),
      currentPeriodEnd: end,
    },
  });
  await platformAudit(ctx, {
    action: 'subscription.changed',
    tenantId,
    metadata: { plan: plan.key, status: input.status },
  });
  return companySubscription(tenantId);
}

/** GET /company/subscription: the company's own plan, limits, usage and modules. */
export async function companySubscription(tenantId: string) {
  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
    include: { plan: true },
  });
  return {
    plan: sub ? planDto(sub.plan) : null,
    status: sub?.status ?? 'TRIALING',
    currentPeriodStart: sub?.currentPeriodStart.toISOString() ?? null,
    currentPeriodEnd: sub?.currentPeriodEnd.toISOString() ?? null,
    modules: (await companyModules(tenantId)) ?? 'all',
    usage: await usageOf(tenantId),
  };
}

// ---------------------------------------------------------------------------
// Feature flags
// ---------------------------------------------------------------------------

export async function listFlags() {
  return prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
}

export async function saveFlag(
  ctx: AdminCtx,
  key: string,
  input: { description: string; enabled: boolean; tenantIds: string[] },
) {
  const flag = await prisma.featureFlag.upsert({
    where: { key },
    update: input,
    create: { key, ...input },
  });
  await platformAudit(ctx, {
    action: 'feature_flag.changed',
    metadata: { key, enabled: input.enabled, tenants: input.tenantIds.length },
  });
  return flag;
}

/** The flags switched on for one company (for the web app). */
export async function flagsFor(tenantId: string) {
  const flags = await prisma.featureFlag.findMany();
  return flags
    .filter(
      (f) =>
        f.enabled || (Array.isArray(f.tenantIds) && (f.tenantIds as string[]).includes(tenantId)),
    )
    .map((f) => f.key);
}

// ---------------------------------------------------------------------------
// Break-glass support access
// ---------------------------------------------------------------------------

const accessDto = (
  a: Prisma.SupportAccessGetPayload<{ include: { tenant: { select: { name: true } } } }>,
) => ({
  id: a.id,
  tenantId: a.tenantId,
  tenantName: a.tenant.name,
  requestedBy: a.requestedBy,
  reason: a.reason,
  status: a.status,
  decidedBy: a.decidedBy,
  decidedAt: a.decidedAt?.toISOString() ?? null,
  expiresAt: a.expiresAt?.toISOString() ?? null,
  active: a.status === 'APPROVED' && !!a.expiresAt && a.expiresAt > new Date(),
  createdAt: a.createdAt.toISOString(),
});

export async function listAccess() {
  const rows = await prisma.supportAccess.findMany({
    include: { tenant: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(accessDto);
}

/** Stores the hours requested in the expiry field until it is approved. */
export async function requestAccess(
  ctx: AdminCtx,
  input: { tenantId: string; reason: string; hours: number },
) {
  const t = await prisma.tenant.findUnique({ where: { id: input.tenantId } });
  if (!t) throw AppError.notFound('Company');
  const a = await prisma.supportAccess.create({
    data: {
      tenantId: input.tenantId,
      requestedBy: ctx.userId,
      reason: input.reason,
      expiresAt: new Date(Date.now() + input.hours * 3_600_000),
    },
    include: { tenant: { select: { name: true } } },
  });
  await platformAudit(ctx, {
    action: 'support_access.requested',
    tenantId: input.tenantId,
    reason: input.reason,
    metadata: { hours: input.hours },
  });
  return accessDto(a);
}

/** A second platform admin decides; nobody approves their own request. */
export async function decideAccess(ctx: AdminCtx, id: string, approve: boolean) {
  const a = await prisma.supportAccess.findUnique({ where: { id } });
  if (!a) throw AppError.notFound('Request');
  if (a.requestedBy === ctx.userId) {
    throw new AppError('FORBIDDEN', 'Another platform admin must approve your request.');
  }
  if (a.status !== 'REQUESTED')
    throw new AppError('CONFLICT', 'This request has already been decided.');
  const hours = a.expiresAt
    ? Math.max(1, Math.round((a.expiresAt.getTime() - a.createdAt.getTime()) / 3_600_000))
    : 1;
  const updated = await prisma.supportAccess.update({
    where: { id },
    data: {
      status: approve ? 'APPROVED' : 'REJECTED',
      decidedBy: ctx.userId,
      decidedAt: new Date(),
      expiresAt: approve ? new Date(Date.now() + hours * 3_600_000) : null,
    },
    include: { tenant: { select: { name: true } } },
  });
  await platformAudit(ctx, {
    action: approve ? 'support_access.approved' : 'support_access.rejected',
    tenantId: a.tenantId,
  });
  return accessDto(updated);
}

export async function revokeAccess(ctx: AdminCtx, id: string) {
  const a = await prisma.supportAccess.update({
    where: { id },
    data: { status: 'REVOKED', expiresAt: new Date() },
    include: { tenant: { select: { name: true } } },
  });
  await platformAudit(ctx, { action: 'support_access.revoked', tenantId: a.tenantId });
  return accessDto(a);
}

/**
 * GET /admin/tenants/:id/support-view: a read-only summary of one company, only
 * with an approved, unexpired grant for this admin; every look is recorded in the
 * platform log AND in the company's own activity log, so it is never silent.
 */
export async function supportView(ctx: AdminCtx, tenantId: string) {
  const grant = await prisma.supportAccess.findFirst({
    where: { tenantId, requestedBy: ctx.userId, status: 'APPROVED', expiresAt: { gt: new Date() } },
  });
  if (!grant) {
    throw new AppError(
      'FORBIDDEN',
      'You need approved, unexpired support access for this company.',
    );
  }
  await platformAudit(ctx, { action: 'support_access.used', tenantId, reason: grant.reason });
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const summary = await withTenant(tenantId, async (tx) => {
    await recordActivity(tx, {
      tenantId,
      actorId: null,
      source: 'platform',
      entityType: 'tenant',
      entityId: tenantId,
      action: 'support_access.used',
      reason: grant.reason,
      requestId: ctx.requestId,
    });
    const [jobs, customers, invoices, failures] = await Promise.all([
      tx.job.groupBy({ by: ['status'], _count: { _all: true } }),
      tx.customer.count(),
      tx.invoice.groupBy({ by: ['status'], _count: { _all: true } }),
      tx.integrationEvent.count({ where: { status: { in: ['FAILED', 'DEAD'] } } }),
    ]);
    return {
      jobs: Object.fromEntries(jobs.map((j) => [j.status, j._count._all])),
      customers,
      invoices: Object.fromEntries(invoices.map((i) => [i.status, i._count._all])),
      failedIntegrationEvents: failures,
    };
  });
  return {
    company: {
      id: tenant.id,
      name: tenant.name,
      status: tenant.status,
      countryCode: tenant.countryCode,
      timezone: tenant.timezone,
    },
    grant: { reason: grant.reason, expiresAt: grant.expiresAt!.toISOString() },
    usage: await usageOf(tenantId),
    ...summary,
  };
}

export async function platformLog(q: { tenantId?: string }) {
  const rows = await prisma.platformAuditEvent.findMany({
    where: q.tenantId ? { tenantId: q.tenantId } : {},
    orderBy: { occurredAt: 'desc' },
    take: 200,
  });
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: rows.flatMap((r) => (r.actorId ? [r.actorId] : [])) } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    actor: r.actorId ? (names.get(r.actorId) ?? null) : null,
    tenantId: r.tenantId,
    reason: r.reason,
    metadata: r.metadata,
    occurredAt: r.occurredAt.toISOString(),
  }));
}

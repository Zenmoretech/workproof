import { prisma, withTenant } from '@workproof/db';
import { AppError } from './errors/app-error';

/**
 * Plan limits (spec F16, §25 "final limits per tier" is a business decision; the
 * values live on each plan and can change any time). A company on a plan with a
 * limit cannot go past it; trial companies (no plan yet) and limits left empty
 * are unlimited. Call outside an open transaction.
 */
type Limits = { users?: number | null; jobsPerMonth?: number | null; storageGb?: number | null };

async function limitsOf(tenantId: string): Promise<Limits | null> {
  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
    include: { plan: true },
  });
  if (!sub || sub.status === 'CANCELLED') return null;
  return (sub.plan.limits ?? {}) as Limits;
}

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

function refuse(issue: string, message: string) {
  return new AppError('CONFLICT', message, [{ field: 'plan', issue }]);
}

/** One more person (an invitation) would still fit the plan. */
export async function assertCanAddPerson(tenantId: string) {
  const limit = (await limitsOf(tenantId))?.users;
  if (!limit) return;
  const [members, invites] = await Promise.all([
    prisma.membership.count({ where: { tenantId, status: { in: ['ACTIVE', 'INVITED'] } } }),
    prisma.invitation.count({
      where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    }),
  ]);
  if (members + invites >= limit) {
    throw refuse(
      'limit_users',
      `Your plan allows ${limit} people. Remove someone or move to a bigger plan to invite more.`,
    );
  }
}

/** One more job this month would still fit the plan. */
export async function assertCanAddJob(tenantId: string) {
  const limit = (await limitsOf(tenantId))?.jobsPerMonth;
  if (!limit) return;
  const used = await withTenant(tenantId, (tx) =>
    tx.job.count({ where: { createdAt: { gte: monthStart() } } }),
  );
  if (used >= limit) {
    throw refuse(
      'limit_jobs',
      `Your plan allows ${limit} new jobs a month, and this month's are used. Move to a bigger plan or wait for next month.`,
    );
  }
}

/** A file of this size would still fit the plan's storage. */
export async function assertCanStore(tenantId: string, bytes: number) {
  const gb = (await limitsOf(tenantId))?.storageGb;
  if (!gb) return;
  const used = await withTenant(tenantId, (tx) =>
    tx.evidenceFile.aggregate({
      where: { status: 'AVAILABLE', deletedAt: null },
      _sum: { sizeBytes: true },
    }),
  );
  if ((used._sum.sizeBytes ?? 0) + bytes > gb * 1024 ** 3) {
    throw refuse(
      'limit_storage',
      `Your plan includes ${gb} GB of storage and it is full. Move to a bigger plan to upload more.`,
    );
  }
}

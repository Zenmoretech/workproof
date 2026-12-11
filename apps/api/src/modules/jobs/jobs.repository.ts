import { prisma, type Prisma, type TenantTx } from '@workproof/db';

const activeAssignments = {
  where: { assignmentStatus: { not: 'REMOVED' } },
  orderBy: { assignedAt: 'asc' },
} satisfies Prisma.Job$assignmentsArgs;

/** What a list row needs. */
export const summaryInclude = {
  customer: { select: { id: true, name: true } },
  site: { select: { id: true, label: true, address: true } },
  jobType: { select: { id: true, name: true, locationCapture: true } },
  assignments: activeAssignments,
} satisfies Prisma.JobInclude;

/** Everything the job page shows. */
export const detailInclude = {
  ...summaryInclude,
  site: {
    select: {
      id: true,
      label: true,
      address: true,
      latitude: true,
      longitude: true,
      accessNotes: true,
    },
  },
  branch: { select: { id: true, name: true } },
  project: { select: { id: true, projectNumber: true, name: true } },
  tasks: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
  checklist: {
    select: {
      id: true,
      name: true,
      version: true,
      items: { orderBy: { sortOrder: 'asc' } },
    },
  },
  responses: true,
  evidence: {
    where: { status: 'AVAILABLE', deletedAt: null },
    select: { id: true, mediaType: true, visibility: true, checklistItemId: true },
  },
} satisfies Prisma.JobInclude;

export type JobSummaryRow = Prisma.JobGetPayload<{ include: typeof summaryInclude }>;
export type JobDetailRow = Prisma.JobGetPayload<{ include: typeof detailInclude }>;

export function findJob(tx: TenantTx, where: Prisma.JobWhereInput) {
  return tx.job.findFirst({ where, include: detailInclude });
}

export function listJobs(
  tx: TenantTx,
  where: Prisma.JobWhereInput,
  take: number,
  cursorId?: string,
) {
  return tx.job.findMany({
    where,
    include: summaryInclude,
    // Soonest first; unscheduled work last, newest first among it.
    orderBy: [
      { scheduledStart: { sort: 'asc', nulls: 'last' } },
      { createdAt: 'desc' },
      { id: 'asc' },
    ],
    take,
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
  });
}

/**
 * The next job number for a company. The row lock on the tenant makes two jobs
 * created at the same moment get different numbers.
 */
export async function nextJobNumber(tx: TenantTx, tenantId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ job_sequence: number }[]>`
    UPDATE "tenants" SET "job_sequence" = "job_sequence" + 1
    WHERE "id" = ${tenantId}::uuid
    RETURNING "job_sequence"`;
  return rows[0]!.job_sequence;
}

/** Display names for people on a page of jobs (users are not tenant-scoped rows). */
export async function userNames(ids: Iterable<string>) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

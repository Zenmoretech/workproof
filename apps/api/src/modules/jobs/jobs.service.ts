import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  formatJobNumber,
  type AssignmentInput,
  type ChecklistAnswerInput,
  type CreateJobInput,
  type JobListQuery,
  type JobStatus,
  type TimelineQuery,
  type TransitionInput,
  type UpdateJobInput,
  type UpdateTaskInput,
} from '@workproof/shared';
import { assertOneUpdated, assertVersion } from '../../common/concurrency';
import { assertCanAddJob } from '../../common/plan-limits';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import { activeMembersWith, canTakeJobs, membersAccess } from '../../common/members';
import type { AuthContext } from '../../types/express';
import {
  decideFromTransition,
  openApprovals,
  sendAfterCommit,
  type ApprovalSideEffects,
} from '../approvals/approvals.service';
import * as auditLog from '../audit/audit.service';
import {
  deliverNotifications,
  queueNotifications,
  type NotificationPayload,
} from '../notifications/notifications.service';
import { checkValues } from '../custom-fields/custom-fields.service';
import { assertNoUnexplainedConflicts, findConflicts, hasWarnings } from '../scheduling/conflicts';
import { factsOf, isOverdue, personIds, toJobDto, toJobSummaryDto } from './jobs.mapper';
import { EDITABLE, WORKING, assertTransition, jobScope } from './jobs.policy';
import * as repo from './jobs.repository';
import { answerProblem, workProblems } from './jobs.rules';

export type Ctx = { auth: AuthContext; requestId: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A job the caller may see, or "not found" (spec §14: ids reveal nothing). */
export async function loadJob(tx: TenantTx, auth: AuthContext, id: string) {
  const job = await repo.findJob(tx, { AND: [{ id }, jobScope(auth)] });
  if (!job) throw AppError.notFound('Job');
  return job;
}

async function timeZoneOf(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
  return t?.timezone ?? 'UTC';
}

function audit(
  tx: TenantTx,
  { auth, requestId }: Ctx,
  jobId: string,
  e: {
    action: string;
    before?: object;
    after?: object;
    metadata?: object;
    reason?: string | null;
  },
) {
  return recordActivity(tx, {
    tenantId: auth.tenantId,
    actorId: auth.userId,
    entityType: 'job',
    entityId: jobId,
    requestId,
    ...(e as Omit<
      Parameters<typeof recordActivity>[1],
      'tenantId' | 'actorId' | 'entityType' | 'entityId'
    >),
  });
}

async function actorName(userId: string) {
  return (
    (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? null
  );
}

function payloadOf(job: {
  id: string;
  jobNumber: number;
  title: string;
  scheduledStart: Date | null;
}) {
  return {
    jobId: job.id,
    jobNumber: job.jobNumber,
    title: job.title,
    scheduledStart: job.scheduledStart?.toISOString() ?? null,
  } satisfies NotificationPayload;
}

/** Supervisors and managers who should hear about submitted work and reported problems. */
function reviewersOf(tx: TenantTx, tenantId: string, branchId: string | null) {
  return activeMembersWith(tenantId, ['approval.review', 'job.close'], branchId, tx);
}

/** Checks the people can take this job: active, able to start jobs, and in its branch. */
export async function assertAssignable(
  tenantId: string,
  userIds: readonly string[],
  branchId: string | null,
  db?: TenantTx,
) {
  const members = await membersAccess(tenantId, userIds, db);
  for (const id of userIds) {
    const m = members.find((x) => x.userId === id);
    if (!canTakeJobs(m)) {
      throw new AppError('VALIDATION_ERROR', 'Choose active team members who can do field work.', [
        { field: 'userIds', issue: 'assignee_not_eligible', meta: { userId: id } },
      ]);
    }
    if (branchId && m.branchId && m.branchId !== branchId) {
      throw new AppError('VALIDATION_ERROR', 'This person works in another branch.', [
        { field: 'userIds', issue: 'assignee_other_branch', meta: { userId: id } },
      ]);
    }
  }
}

// ---------------------------------------------------------------------------
// List and read
// ---------------------------------------------------------------------------

export async function list(auth: AuthContext, q: JobListQuery) {
  const page = await withTenant(auth.tenantId, async (tx) => {
    const and: Prisma.JobWhereInput[] = [jobScope(auth)];
    if (q.status?.length) and.push({ status: { in: q.status } });
    if (q.customerId) and.push({ customerId: q.customerId });
    if (q.assigneeId || q.mine === 'true') {
      and.push({
        assignments: {
          some: {
            userId: q.mine === 'true' ? auth.userId : q.assigneeId,
            assignmentStatus: { not: 'REMOVED' },
          },
        },
      });
    }
    if (q.from) and.push({ scheduledEnd: { gt: new Date(q.from) } });
    if (q.to) and.push({ scheduledStart: { lt: new Date(q.to) } });
    if (q.q) {
      const n = Number(q.q.replace(/^j-?/i, ''));
      and.push({
        OR: [
          { title: { contains: q.q, mode: 'insensitive' } },
          { customer: { name: { contains: q.q, mode: 'insensitive' } } },
          { site: { address: { contains: q.q, mode: 'insensitive' } } },
          ...(Number.isInteger(n) && n > 0 && n < 2 ** 31 ? [{ jobNumber: n }] : []),
        ],
      });
    }
    const rows = await repo.listJobs(tx, { AND: and }, q.limit + 1, decodeCursor(q.cursor));
    return toCursorPage(rows, q.limit);
  });
  // Names are looked up after the transaction, never while it holds the connection.
  const names = await repo.userNames(personIds(page.items));
  return { ...page, items: page.items.map((j) => toJobSummaryDto(j, names)) };
}

export async function get(auth: AuthContext, id: string) {
  const job = await withTenant(auth.tenantId, (tx) => loadJob(tx, auth, id));
  const names = await repo.userNames(personIds([job]));
  return toJobDto(job, names, auth);
}

export async function activity(auth: AuthContext, id: string, q: TimelineQuery) {
  await withTenant(auth.tenantId, (tx) => loadJob(tx, auth, id));
  return auditLog.timeline(auth, { type: 'job', id }, q);
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/** A job may join a project only of the same customer, and not a finished one. */
async function assertProjectFor(tx: TenantTx, projectId: string, customerId: string) {
  const p = await tx.project.findUnique({ where: { id: projectId } });
  if (!p || p.customerId !== customerId || p.status === 'COMPLETED' || p.status === 'CANCELLED') {
    throw new AppError('VALIDATION_ERROR', 'Choose an open project of this customer.', [
      { field: 'projectId', issue: 'project_invalid' },
    ]);
  }
}

/**
 * Copy a job (spec §6.4 "job duplication"): a new draft with the same customer,
 * site, type, project, instructions, tasks, checklist and rules, but no date and
 * no people, since those differ for each visit. It goes through create(), so
 * every rule and the audit trail apply as for any new job.
 */
export async function duplicate(ctx: Ctx, id: string) {
  const { auth } = ctx;
  const source = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    const project = job.projectId
      ? await tx.project.findUnique({ where: { id: job.projectId } })
      : null;
    const checklist = job.checklistTemplateId
      ? await tx.checklistTemplate.findUnique({ where: { id: job.checklistTemplateId } })
      : null;
    return {
      job,
      projectOpen: !!project && project.status !== 'COMPLETED' && project.status !== 'CANCELLED',
      checklistActive: !!checklist?.active,
    };
  });
  const { job } = source;
  return create(ctx, {
    customerId: job.customerId,
    siteId: job.siteId,
    jobTypeId: job.jobTypeId,
    branchId: job.branchId,
    projectId: source.projectOpen ? job.projectId : null,
    title: job.title,
    description: job.description,
    instructions: job.instructions,
    materials: job.materials,
    priority: job.priority,
    estimatedMinutes: job.estimatedMinutes,
    billable: job.billable,
    approvalPolicy: job.approvalPolicy,
    // An older checklist version that is no longer in use: the job type's current one applies.
    ...(source.checklistActive ? { checklistTemplateId: job.checklistTemplateId } : {}),
    requiredEvidence: job.requiredEvidence as CreateJobInput['requiredEvidence'],
    tasks: job.tasks.map((t) => t.title).slice(0, 50),
  });
}

/**
 * `requireFields`: every required custom field needs an answer. Off for work the
 * system creates on its own (service plan visits), which nobody fills in.
 */
export async function create(
  ctx: Ctx,
  input: CreateJobInput,
  opts: { requireFields: boolean } = { requireFields: true },
) {
  const { auth } = ctx;
  await assertCanAddJob(auth.tenantId);
  if (input.assigneeIds?.length && !auth.permissions.has('job.assign')) throw AppError.forbidden();
  const timeZone = await timeZoneOf(auth.tenantId);

  const branchId =
    input.branchId ?? (auth.branchIds && auth.branchIds.length === 1 ? auth.branchIds[0]! : null);
  if (branchId && auth.branchIds && !auth.branchIds.includes(branchId)) throw AppError.forbidden();
  const assigneeIds = [...new Set(input.assigneeIds ?? [])];
  if (assigneeIds.length) await assertAssignable(auth.tenantId, assigneeIds, branchId);

  const { id, emails } = await withTenant(auth.tenantId, async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw AppError.notFound('Customer');
    if (customer.status !== 'ACTIVE' || customer.anonymizedAt) {
      throw new AppError('VALIDATION_ERROR', 'This customer is archived.', [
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
    if (branchId && !(await tx.branch.findUnique({ where: { id: branchId } }))) {
      throw AppError.notFound('Branch');
    }
    if (input.projectId) await assertProjectFor(tx, input.projectId, customer.id);
    const jobType = input.jobTypeId
      ? await tx.jobType.findUnique({ where: { id: input.jobTypeId } })
      : null;
    if (input.jobTypeId && (!jobType || jobType.status !== 'ACTIVE')) {
      throw new AppError('VALIDATION_ERROR', 'Choose an active job type.', [
        { field: 'jobTypeId', issue: 'job_type_invalid' },
      ]);
    }

    // The checklist: chosen directly, else the job type's (newest active version).
    let checklistTemplateId: string | null = null;
    if (input.checklistTemplateId) {
      const t = await tx.checklistTemplate.findUnique({ where: { id: input.checklistTemplateId } });
      if (!t || !t.active) {
        throw new AppError('VALIDATION_ERROR', 'Choose an active checklist.', [
          { field: 'checklistTemplateId', issue: 'checklist_invalid' },
        ]);
      }
      checklistTemplateId = t.id;
    } else if (jobType?.checklistFamilyId) {
      const t = await tx.checklistTemplate.findFirst({
        where: { familyId: jobType.checklistFamilyId, active: true },
      });
      checklistTemplateId = t?.id ?? null;
    }

    const approvalPolicy =
      input.approvalPolicy ??
      (input.approvalRequired === true
        ? jobType && jobType.approvalPolicy !== 'NONE'
          ? jobType.approvalPolicy
          : 'SUPERVISOR'
        : input.approvalRequired === false
          ? 'NONE'
          : (jobType?.approvalPolicy ?? 'NONE'));

    const start = input.scheduledStart ? new Date(input.scheduledStart) : null;
    const end = input.scheduledEnd ? new Date(input.scheduledEnd) : null;
    let warnings = null;
    if (start && end && assigneeIds.length) {
      warnings = await findConflicts(tx, { userIds: assigneeIds, start, end, timeZone });
      assertNoUnexplainedConflicts(warnings, input.overrideReason);
    }

    const customFields = await checkValues(
      tx,
      'JOB',
      input.customFields,
      {},
      {
        requireAll: opts.requireFields,
      },
    );

    const status: JobStatus = start ? (assigneeIds.length ? 'ASSIGNED' : 'SCHEDULED') : 'DRAFT';
    const job = await tx.job.create({
      data: {
        tenantId: auth.tenantId,
        jobNumber: await repo.nextJobNumber(tx, auth.tenantId),
        branchId,
        customerId: customer.id,
        siteId: input.siteId ?? null,
        projectId: input.projectId ?? null,
        jobTypeId: jobType?.id ?? null,
        title: input.title,
        description: input.description ?? null,
        instructions: input.instructions ?? null,
        materials: input.materials ?? null,
        status,
        priority: input.priority ?? jobType?.defaultPriority ?? 'NORMAL',
        scheduledStart: start,
        scheduledEnd: end,
        estimatedMinutes: input.estimatedMinutes ?? jobType?.defaultDurationMinutes ?? null,
        billable: input.billable ?? jobType?.billableDefault ?? true,
        approvalPolicy,
        checklistTemplateId,
        requiredEvidence: (input.requiredEvidence ??
          (jobType?.requiredEvidence as Prisma.InputJsonValue | undefined) ??
          []) as Prisma.InputJsonValue,
        customFields,
        createdBy: auth.userId,
        assignments: {
          create: assigneeIds.map((userId) => ({
            tenantId: auth.tenantId,
            userId,
            assignedBy: auth.userId,
          })),
        },
        tasks: {
          create: (input.tasks ?? []).map((title, i) => ({
            tenantId: auth.tenantId,
            title,
            sortOrder: i,
          })),
        },
      },
    });

    await audit(tx, ctx, job.id, {
      action: 'job.created',
      after: {
        jobNumber: job.jobNumber,
        status: job.status,
        priority: job.priority,
        scheduledStart: job.scheduledStart?.toISOString() ?? null,
        scheduledEnd: job.scheduledEnd?.toISOString() ?? null,
        assignees: assigneeIds,
      },
    });
    if (warnings && hasWarnings(warnings)) {
      await audit(tx, ctx, job.id, {
        action: 'job.schedule_override',
        reason: input.overrideReason,
        metadata: { overlaps: warnings.overlaps.length, outsideHours: warnings.outsideHours },
      });
    }
    const emails = await queueNotifications(tx, {
      tenantId: auth.tenantId,
      eventType: 'job.assigned',
      userIds: assigneeIds,
      payload: payloadOf(job),
      dedupeKey: `job.assigned:${job.id}`,
      excludeUserId: auth.userId,
    });
    return { id: job.id, emails };
  });
  await deliverNotifications(auth.tenantId, emails);
  return get(auth, id);
}

// ---------------------------------------------------------------------------
// Edit and reschedule
// ---------------------------------------------------------------------------

export async function update(ctx: Ctx, id: string, input: UpdateJobInput) {
  const { auth } = ctx;
  const timeZone = await timeZoneOf(auth.tenantId);
  const emails = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    assertVersion(input.version, job.version);
    if (!EDITABLE.includes(job.status as JobStatus)) {
      throw new AppError('INVALID_TRANSITION', 'This job can no longer be changed.');
    }
    if (input.projectId) await assertProjectFor(tx, input.projectId, job.customerId);
    if (
      input.approvalPolicy !== undefined &&
      !['DRAFT', 'SCHEDULED', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'].includes(job.status)
    ) {
      throw new AppError(
        'INVALID_TRANSITION',
        'The approval rule cannot change after work is submitted.',
      );
    }
    if (input.siteId) {
      const site = await tx.customerSite.findUnique({ where: { id: input.siteId } });
      if (!site || site.customerId !== job.customerId || site.status !== 'ACTIVE') {
        throw new AppError('VALIDATION_ERROR', 'Choose one of this customer’s active sites.', [
          { field: 'siteId', issue: 'site_invalid' },
        ]);
      }
    }
    if (input.branchId !== undefined && input.branchId !== null) {
      if (auth.branchIds && !auth.branchIds.includes(input.branchId)) throw AppError.forbidden();
      if (!(await tx.branch.findUnique({ where: { id: input.branchId } }))) {
        throw AppError.notFound('Branch');
      }
    }

    const data: Prisma.JobUncheckedUpdateInput = {};
    const changed: string[] = [];
    const set = <K extends keyof UpdateJobInput>(k: K, v: unknown, current: unknown) => {
      if (v === undefined || JSON.stringify(v) === JSON.stringify(current)) return;
      (data as Record<string, unknown>)[k] = v;
      changed.push(k);
    };
    set('title', input.title, job.title);
    set('description', input.description, job.description);
    set('instructions', input.instructions, job.instructions);
    set('materials', input.materials, job.materials);
    set('priority', input.priority, job.priority);
    set('siteId', input.siteId, job.siteId);
    set('branchId', input.branchId, job.branchId);
    set('projectId', input.projectId, job.projectId);
    set('estimatedMinutes', input.estimatedMinutes, job.estimatedMinutes);
    set('billable', input.billable, job.billable);
    set('approvalPolicy', input.approvalPolicy, job.approvalPolicy);
    set('requiredEvidence', input.requiredEvidence, job.requiredEvidence);
    if (input.customFields !== undefined) {
      set(
        'customFields',
        await checkValues(tx, 'JOB', input.customFields, job.customFields, { requireAll: true }),
        job.customFields,
      );
    }

    // Rescheduling.
    let rescheduled = false;
    if (input.scheduledStart !== undefined) {
      const start = input.scheduledStart ? new Date(input.scheduledStart) : null;
      const end = input.scheduledEnd ? new Date(input.scheduledEnd) : null;
      if (!start && job.status !== 'DRAFT') {
        throw new AppError('VALIDATION_ERROR', 'A scheduled job needs a date and time.', [
          { field: 'scheduledStart', issue: 'required' },
        ]);
      }
      if (
        start?.getTime() !== job.scheduledStart?.getTime() ||
        end?.getTime() !== job.scheduledEnd?.getTime()
      ) {
        data.scheduledStart = start;
        data.scheduledEnd = end;
        data.overdueNotifiedAt = null;
        changed.push('scheduledStart', 'scheduledEnd');
        rescheduled = true;
        if (start && end && job.assignments.length) {
          const warnings = await findConflicts(tx, {
            userIds: job.assignments.map((a) => a.userId),
            start,
            end,
            excludeJobId: job.id,
            timeZone,
          });
          assertNoUnexplainedConflicts(warnings, input.overrideReason);
          if (hasWarnings(warnings)) {
            await audit(tx, ctx, job.id, {
              action: 'job.schedule_override',
              reason: input.overrideReason,
              metadata: { overlaps: warnings.overlaps.length, outsideHours: warnings.outsideHours },
            });
          }
        }
      }
    }
    if (changed.length === 0) return [];

    // Guarded by the version read above: a parallel edit makes this match nothing.
    const { count } = await tx.job.updateMany({
      where: { id, version: job.version },
      data: { ...(data as Prisma.JobUncheckedUpdateManyInput), version: { increment: 1 } },
    });
    assertOneUpdated(count);
    const updated = await tx.job.findUniqueOrThrow({ where: { id } });
    await audit(tx, ctx, id, {
      action: rescheduled ? 'job.rescheduled' : 'job.updated',
      before: rescheduled
        ? {
            scheduledStart: job.scheduledStart?.toISOString() ?? null,
            scheduledEnd: job.scheduledEnd?.toISOString() ?? null,
          }
        : undefined,
      after: {
        ...(rescheduled
          ? {
              scheduledStart: updated.scheduledStart?.toISOString() ?? null,
              scheduledEnd: updated.scheduledEnd?.toISOString() ?? null,
            }
          : {}),
        fields: changed,
      },
    });
    if (!rescheduled || job.assignments.length === 0) return [];
    return queueNotifications(tx, {
      tenantId: auth.tenantId,
      eventType: 'job.schedule_changed',
      userIds: job.assignments.map((a) => a.userId),
      payload: payloadOf(updated),
      dedupeKey: `job.schedule_changed:${id}:${updated.scheduledStart?.toISOString() ?? 'none'}`,
      excludeUserId: auth.userId,
    });
  });
  await deliverNotifications(auth.tenantId, emails);
  return get(auth, id);
}

// ---------------------------------------------------------------------------
// Assignment (F5 assign / reassign, F7 clashes)
// ---------------------------------------------------------------------------

export async function setAssignees(ctx: Ctx, id: string, input: AssignmentInput) {
  const { auth } = ctx;
  const timeZone = await timeZoneOf(auth.tenantId);
  const wanted = [...new Set(input.userIds)];

  const emails = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    if (!EDITABLE.includes(job.status as JobStatus)) {
      throw new AppError('INVALID_TRANSITION', 'People can no longer be changed on this job.');
    }
    const current = job.assignments.map((a) => a.userId);
    const added = wanted.filter((u) => !current.includes(u));
    const removed = current.filter((u) => !wanted.includes(u));
    if (added.length === 0 && removed.length === 0) return [];

    if (removed.length && !input.reason) {
      throw new AppError('VALIDATION_ERROR', 'Say why people are being taken off this job.', [
        { field: 'reason', issue: 'required' },
      ]);
    }
    if (wanted.length === 0 && !['DRAFT', 'SCHEDULED'].includes(job.status)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This job needs at least one person. Assign someone else, or cancel the job.',
        [{ field: 'userIds', issue: 'required' }],
      );
    }
    if (added.length) await assertAssignable(auth.tenantId, added, job.branchId, tx);

    let warnings = null;
    if (added.length && job.scheduledStart && job.scheduledEnd) {
      warnings = await findConflicts(tx, {
        userIds: added,
        start: job.scheduledStart,
        end: job.scheduledEnd,
        excludeJobId: job.id,
        timeZone,
      });
      assertNoUnexplainedConflicts(warnings, input.overrideReason);
    }

    if (removed.length) {
      await tx.jobAssignment.updateMany({
        where: { jobId: id, userId: { in: removed }, assignmentStatus: { not: 'REMOVED' } },
        data: {
          assignmentStatus: 'REMOVED',
          removedAt: new Date(),
          removedReason: input.reason ?? null,
        },
      });
    }
    if (added.length) {
      await tx.jobAssignment.createMany({
        data: added.map((userId) => ({
          tenantId: auth.tenantId,
          jobId: id,
          userId,
          assignedBy: auth.userId,
        })),
      });
    }
    await audit(tx, ctx, id, {
      action: 'job.assignees_changed',
      before: { assignees: current },
      after: { assignees: wanted },
      reason: input.reason ?? null,
    });
    if (warnings && hasWarnings(warnings)) {
      await audit(tx, ctx, id, {
        action: 'job.schedule_override',
        reason: input.overrideReason,
        metadata: { overlaps: warnings.overlaps.length, outsideHours: warnings.outsideHours },
      });
    }
    // A scheduled job with people on it is assigned (spec §7 scheduled -> assigned).
    if (job.status === 'SCHEDULED' && wanted.length > 0) {
      await tx.job.update({ where: { id }, data: { status: 'ASSIGNED' } });
      await audit(tx, ctx, id, {
        action: 'job.assigned',
        before: { status: 'SCHEDULED' },
        after: { status: 'ASSIGNED' },
      });
    }
    return queueNotifications(tx, {
      tenantId: auth.tenantId,
      eventType: 'job.assigned',
      userIds: added,
      payload: payloadOf(job),
      dedupeKey: `job.assigned:${id}:${Date.now()}`,
      excludeUserId: auth.userId,
    });
  });
  await deliverNotifications(auth.tenantId, emails);
  return get(auth, id);
}

// ---------------------------------------------------------------------------
// Status changes (spec §7): explicit allowed transitions only
// ---------------------------------------------------------------------------

/** The activity name for each move, e.g. "job.submitted" (spec Appendix C). */
const ACTION: Partial<Record<JobStatus, string>> = {
  SCHEDULED: 'job.scheduled',
  ASSIGNED: 'job.assigned',
  ACCEPTED: 'job.accepted',
  IN_PROGRESS: 'job.started',
  ON_HOLD: 'job.paused',
  SUBMITTED: 'job.submitted',
  AWAITING_APPROVAL: 'job.sent_for_approval',
  COMPLETED: 'job.completed',
  REWORK_REQUIRED: 'job.rework_required',
  CANCELLED: 'job.cancelled',
  ARCHIVED: 'job.archived',
};

export async function transition(ctx: Ctx, id: string, input: TransitionInput) {
  const { auth } = ctx;
  const name = await actorName(auth.userId);
  let approvalFx: ApprovalSideEffects | null = null;
  const emails = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    const from = job.status as JobStatus;
    const to = input.to;
    assertTransition(auth, factsOf(job, auth), to, input.reason);

    // F11: leaving "awaiting approval" is a decision on the open approval request,
    // recorded there (the supervisor's, or an override of the customer's).
    if (from === 'AWAITING_APPROVAL' && (to === 'COMPLETED' || to === 'REWORK_REQUIRED')) {
      approvalFx = await decideFromTransition(tx, ctx, id, to, input.reason, input.overrideReason);
      return [];
    }

    // AC-07: required work must be done before submitting, unless a manager
    // with job.close overrides it, with the reason recorded.
    let overridden: ReturnType<typeof workProblems> = [];
    if (to === 'SUBMITTED') {
      const problems = workProblems(job);
      if (problems.length) {
        if (!input.overrideReason) {
          throw new AppError('CONFLICT', 'Some required work is not done yet.', problems);
        }
        if (!auth.permissions.has('job.close')) throw AppError.forbidden();
        overridden = problems;
      }
    }

    const now = new Date();
    const data: Prisma.JobUncheckedUpdateInput = { status: to };
    if (to === 'IN_PROGRESS') {
      data.statusReason = null;
      if (!job.startedAt) data.startedAt = now;
    }
    if (to === 'ON_HOLD' || to === 'CANCELLED' || to === 'REWORK_REQUIRED') {
      data.statusReason = input.reason ?? null;
    }
    if (to === 'SUBMITTED') data.submittedAt = now;
    if (to === 'COMPLETED') data.completedAt = now;
    if (to === 'CANCELLED') data.cancelledAt = now;
    // Approval needed: submitted work goes straight on to awaiting approval (spec §7, system step).
    const needsApproval = to === 'SUBMITTED' && job.approvalPolicy !== 'NONE';
    if (needsApproval) data.status = 'AWAITING_APPROVAL';

    // Only move from the state we read: two people pressing at once cannot both win.
    const { count } = await tx.job.updateMany({ where: { id, status: from }, data });
    if (count !== 1) {
      throw new AppError(
        'CONFLICT',
        'This job was just changed by someone else. Refresh and try again.',
      );
    }
    if (to === 'ACCEPTED') {
      await tx.jobAssignment.updateMany({
        where: { jobId: id, userId: auth.userId, assignmentStatus: 'ASSIGNED' },
        data: { assignmentStatus: 'ACCEPTED' },
      });
    }

    const evidenceCount = job.evidence.length;
    await audit(tx, ctx, id, {
      action:
        from === 'ON_HOLD' && to === 'IN_PROGRESS'
          ? 'job.resumed'
          : from === 'REWORK_REQUIRED' && to === 'IN_PROGRESS'
            ? 'job.rework_started'
            : ACTION[to]!,
      before: { status: from },
      after: { status: to },
      reason: input.reason ?? null,
      metadata:
        to === 'SUBMITTED'
          ? {
              evidenceCount,
              checklistCompleted: workProblems(job).every((p) => p.field !== 'checklist'),
            }
          : to === 'COMPLETED' && from === 'AWAITING_APPROVAL'
            ? { decision: 'approved' }
            : undefined,
    });
    if (overridden.length) {
      await audit(tx, ctx, id, {
        action: 'job.requirements_overridden',
        reason: input.overrideReason,
        metadata: { problems: overridden.map((p) => p.issue) },
      });
    }
    if (needsApproval || to === 'AWAITING_APPROVAL') {
      approvalFx = await openApprovals(tx, ctx, job);
    }
    if (needsApproval) {
      await recordActivity(tx, {
        tenantId: auth.tenantId,
        actorId: null,
        source: 'system',
        entityType: 'job',
        entityId: id,
        action: 'job.sent_for_approval',
        before: { status: 'SUBMITTED' },
        after: { status: 'AWAITING_APPROVAL' },
        metadata: { approvalPolicy: job.approvalPolicy },
        requestId: ctx.requestId,
      });
    }

    const payload = { ...payloadOf(job), actorName: name, reason: input.reason ?? null };
    if (to === 'SUBMITTED') {
      return queueNotifications(tx, {
        tenantId: auth.tenantId,
        eventType: 'job.submitted',
        userIds: await reviewersOf(tx, auth.tenantId, job.branchId),
        payload,
        dedupeKey: `job.submitted:${id}:${now.toISOString()}`,
        excludeUserId: auth.userId,
      });
    }
    if (to === 'REWORK_REQUIRED') {
      return queueNotifications(tx, {
        tenantId: auth.tenantId,
        eventType: 'job.rework_required',
        userIds: job.assignments.map((a) => a.userId),
        payload,
        dedupeKey: `job.rework_required:${id}:${now.toISOString()}`,
        excludeUserId: auth.userId,
      });
    }
    return [];
  });
  await deliverNotifications(auth.tenantId, emails);
  if (approvalFx) await sendAfterCommit(auth.tenantId, approvalFx);
  return get(auth, id);
}

/** POST /jobs/:id/submit (spec §13): submit the work for review. */
export function submit(ctx: Ctx, id: string, overrideReason?: string) {
  return transition(ctx, id, { to: 'SUBMITTED', ...(overrideReason ? { overrideReason } : {}) });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

/** Assigned staff record work while it is under way; managers (job.update) any time it is open. */
function assertCanRecordWork(auth: AuthContext, job: repo.JobDetailRow) {
  const assignee = job.assignments.some((a) => a.userId === auth.userId);
  if (auth.permissions.has('job.update') && EDITABLE.includes(job.status as JobStatus)) return;
  if (assignee && auth.permissions.has('job.start') && WORKING.includes(job.status as JobStatus))
    return;
  if (!assignee && !auth.permissions.has('job.update')) {
    throw new AppError('FORBIDDEN', 'Only the people assigned to this job can do this.');
  }
  throw new AppError('INVALID_TRANSITION', 'Work can only be recorded while the job is under way.');
}

export async function addTask(ctx: Ctx, id: string, input: { title: string; required?: boolean }) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    if (!auth.permissions.has('job.update')) throw AppError.forbidden();
    if (!EDITABLE.includes(job.status as JobStatus)) {
      throw new AppError('INVALID_TRANSITION', 'Tasks can no longer be added to this job.');
    }
    const task = await tx.jobTask.create({
      data: {
        tenantId: auth.tenantId,
        jobId: id,
        title: input.title,
        required: input.required ?? true,
        sortOrder: job.tasks.length,
      },
    });
    await audit(tx, ctx, id, { action: 'job.task_added', metadata: { taskId: task.id } });
  });
  return get(auth, id);
}

export async function updateTask(ctx: Ctx, id: string, taskId: string, input: UpdateTaskInput) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    const task = job.tasks.find((t) => t.id === taskId);
    if (!task) throw AppError.notFound('Task');
    const onlyStatus = Object.keys(input).every((k) => k === 'status');
    if (onlyStatus) assertCanRecordWork(auth, job);
    else if (!auth.permissions.has('job.update')) throw AppError.forbidden();

    const data: Prisma.JobTaskUpdateInput = { ...input };
    if (input.status && input.status !== task.status) {
      data.completedBy = input.status === 'DONE' ? auth.userId : null;
      data.completedAt = input.status === 'DONE' ? new Date() : null;
    }
    await tx.jobTask.update({ where: { id: taskId }, data });
    await audit(tx, ctx, id, {
      action:
        input.status && input.status !== task.status
          ? input.status === 'DONE'
            ? 'job.task_completed'
            : 'job.task_reopened'
          : 'job.task_updated',
      metadata: { taskId },
    });
  });
  return get(auth, id);
}

// ---------------------------------------------------------------------------
// Comments and reported problems
// ---------------------------------------------------------------------------

export async function listComments(auth: AuthContext, id: string) {
  const rows = await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, id);
    return tx.jobComment.findMany({
      where: { jobId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  });
  const names = await repo.userNames(rows.flatMap((c) => (c.authorId ? [c.authorId] : [])));
  return rows.map((c) => ({
    id: c.id,
    kind: c.kind,
    body: c.body,
    author: c.authorId ? { id: c.authorId, name: names.get(c.authorId) ?? null } : null,
    createdAt: c.createdAt.toISOString(),
  }));
}

export async function addComment(
  ctx: Ctx,
  id: string,
  input: { body: string; kind: 'COMMENT' | 'ISSUE' },
) {
  const { auth } = ctx;
  const name = await actorName(auth.userId);
  const emails = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    if (job.status === 'ARCHIVED') {
      throw new AppError('INVALID_TRANSITION', 'This job is archived.');
    }
    const comment = await tx.jobComment.create({
      data: {
        tenantId: auth.tenantId,
        jobId: id,
        authorId: auth.userId,
        kind: input.kind,
        body: input.body,
      },
    });
    // The text is not copied into the audit log: it may hold personal details.
    await audit(tx, ctx, id, {
      action: input.kind === 'ISSUE' ? 'job.issue_reported' : 'job.comment_added',
      metadata: { commentId: comment.id },
    });
    if (input.kind !== 'ISSUE') return [];
    return queueNotifications(tx, {
      tenantId: auth.tenantId,
      eventType: 'job.issue_reported',
      userIds: await reviewersOf(tx, auth.tenantId, job.branchId),
      payload: { ...payloadOf(job), actorName: name, reason: input.body.slice(0, 500) },
      dedupeKey: `job.issue_reported:${comment.id}`,
      excludeUserId: auth.userId,
    });
  });
  await deliverNotifications(auth.tenantId, emails);
  return listComments(auth, id);
}

// ---------------------------------------------------------------------------
// Checklist answers (F6)
// ---------------------------------------------------------------------------

export async function checklist(auth: AuthContext, id: string) {
  const job = await withTenant(auth.tenantId, (tx) => loadJob(tx, auth, id));
  const names = await repo.userNames(
    job.responses.flatMap((r) => (r.completedBy ? [r.completedBy] : [])),
  );
  const answers = new Map(job.responses.map((r) => [r.itemId, r]));
  return {
    template: job.checklist
      ? { id: job.checklist.id, name: job.checklist.name, version: job.checklist.version }
      : null,
    items: (job.checklist?.items ?? []).map((i) => {
      const a = answers.get(i.id);
      return {
        id: i.id,
        section: i.section,
        label: i.label,
        responseType: i.responseType,
        required: i.required,
        evidenceRequired: i.evidenceRequired,
        options: i.options,
        evidenceCount: job.evidence.filter((e) => e.checklistItemId === i.id).length,
        answer: a
          ? {
              response: a.response,
              note: a.note,
              completedBy: a.completedBy
                ? { id: a.completedBy, name: names.get(a.completedBy) ?? null }
                : null,
              completedAt: a.completedAt.toISOString(),
            }
          : null,
      };
    }),
  };
}

export async function answer(ctx: Ctx, id: string, itemId: string, input: ChecklistAnswerInput) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, id);
    assertCanRecordWork(auth, job);
    const item = job.checklist?.items.find((i) => i.id === itemId);
    if (!item) throw AppError.notFound('Checklist item');
    const problem = answerProblem(item, input.response);
    if (problem) {
      throw new AppError('VALIDATION_ERROR', 'This answer does not fit the question.', [
        { field: 'response', issue: problem },
      ]);
    }
    await tx.jobChecklistResponse.upsert({
      where: { jobId_itemId: { jobId: id, itemId } },
      update: {
        response: input.response as Prisma.InputJsonValue,
        note: input.note ?? null,
        completedBy: auth.userId,
        completedAt: new Date(),
      },
      create: {
        tenantId: auth.tenantId,
        jobId: id,
        itemId,
        response: input.response as Prisma.InputJsonValue,
        note: input.note ?? null,
        completedBy: auth.userId,
      },
    });
    await audit(tx, ctx, id, { action: 'job.checklist_answered', metadata: { itemId } });
  });
  return checklist(auth, id);
}

export { formatJobNumber, isOverdue };

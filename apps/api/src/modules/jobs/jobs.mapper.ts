import {
  JOB_STATUSES,
  SCHEDULED_WORK_STATUSES,
  formatJobNumber,
  type JobStatus,
} from '@workproof/shared';
import type { AuthContext } from '../../types/express';
import { allowedTransitions, type JobFacts } from './jobs.policy';
import type { JobDetailRow, JobSummaryRow } from './jobs.repository';
import { isAnswered, workProblems } from './jobs.rules';

type Names = Map<string, string>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function isOverdue(job: { status: string; scheduledEnd: Date | null }, now = new Date()) {
  return (
    !!job.scheduledEnd &&
    job.scheduledEnd < now &&
    SCHEDULED_WORK_STATUSES.includes(job.status as JobStatus)
  );
}

export function factsOf(job: JobSummaryRow, auth: AuthContext): JobFacts {
  return {
    status: job.status as JobStatus,
    scheduledStart: job.scheduledStart,
    scheduledEnd: job.scheduledEnd,
    approvalPolicy: job.approvalPolicy,
    isAssignee: job.assignments.some((a) => a.userId === auth.userId),
    activeAssignees: job.assignments.length,
  };
}

const assignees = (job: JobSummaryRow, names: Names) =>
  job.assignments.map((a) => ({
    userId: a.userId,
    name: names.get(a.userId) ?? null,
    status: a.assignmentStatus,
    assignedAt: a.assignedAt.toISOString(),
  }));

export function toJobSummaryDto(job: JobSummaryRow, names: Names) {
  return {
    id: job.id,
    number: formatJobNumber(job.jobNumber),
    title: job.title,
    status: job.status,
    priority: job.priority,
    customer: job.customer,
    site: job.site,
    jobType: job.jobType,
    branchId: job.branchId,
    scheduledStart: iso(job.scheduledStart),
    scheduledEnd: iso(job.scheduledEnd),
    estimatedMinutes: job.estimatedMinutes,
    assignees: assignees(job, names),
    overdue: isOverdue(job),
  };
}

export function toJobDto(job: JobDetailRow, names: Names, auth: AuthContext) {
  const answers = new Map(job.responses.map((r) => [r.itemId, r.response]));
  const items = job.checklist?.items ?? [];
  const facts = factsOf(job, auth);
  return {
    ...toJobSummaryDto(job, names),
    description: job.description,
    instructions: job.instructions,
    materials: job.materials,
    site: job.site
      ? {
          ...job.site,
          latitude: job.site.latitude?.toString() ?? null,
          longitude: job.site.longitude?.toString() ?? null,
        }
      : null,
    branch: job.branch,
    project: job.project
      ? { id: job.project.id, number: `P-${job.project.projectNumber}`, name: job.project.name }
      : null,
    /** Send back with an edit: refused if someone else changed the job since. */
    version: job.version,
    billable: job.billable,
    approvalPolicy: job.approvalPolicy,
    requiredEvidence: job.requiredEvidence,
    customFields: (job.customFields ?? {}) as Record<string, string | number | boolean>,
    statusReason: job.statusReason,
    createdBy: job.createdBy ? { id: job.createdBy, name: names.get(job.createdBy) ?? null } : null,
    createdAt: job.createdAt.toISOString(),
    startedAt: iso(job.startedAt),
    submittedAt: iso(job.submittedAt),
    completedAt: iso(job.completedAt),
    cancelledAt: iso(job.cancelledAt),
    tasks: job.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      required: t.required,
      sortOrder: t.sortOrder,
      completedBy: t.completedBy
        ? { id: t.completedBy, name: names.get(t.completedBy) ?? null }
        : null,
      completedAt: iso(t.completedAt),
    })),
    checklist: job.checklist
      ? {
          templateId: job.checklist.id,
          name: job.checklist.name,
          version: job.checklist.version,
          total: items.length,
          answered: items.filter((i) => isAnswered(i, answers.get(i.id))).length,
          requiredOpen: items.filter((i) => i.required && !isAnswered(i, answers.get(i.id))).length,
        }
      : null,
    evidenceCount: job.evidence.length,
    /** What is still missing before the work can be submitted (AC-07). */
    openRequirements: workProblems(job),
    /** The status changes this person may make now: the buttons to show. */
    allowedTransitions: allowedTransitions(auth, facts, JOB_STATUSES),
    isAssignee: facts.isAssignee,
  };
}

export type JobDto = ReturnType<typeof toJobDto>;

/** Every person id a page of jobs mentions, for one name lookup. */
export function personIds(jobs: (JobSummaryRow | JobDetailRow)[]) {
  return jobs.flatMap((j) => [
    ...j.assignments.map((a) => a.userId),
    ...('tasks' in j ? j.tasks.flatMap((t) => (t.completedBy ? [t.completedBy] : [])) : []),
    ...('createdBy' in j && j.createdBy ? [j.createdBy] : []),
  ]);
}

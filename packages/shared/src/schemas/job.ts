import { z } from 'zod';
import { JOB_PRIORITIES, JOB_STATUSES } from '../constants/statuses';
import { customFieldValuesSchema } from './custom-field';

/** F5 job management, F7 scheduling request shapes (spec §6.4, §6.5, §7, Appendix A). */

export const APPROVAL_POLICIES = ['NONE', 'SUPERVISOR', 'CUSTOMER', 'BOTH'] as const;
export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export const EVIDENCE_KINDS = ['photo', 'video', 'document'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** "At least N photos, visible to the customer" (spec §9 required evidence policy). */
export const requiredEvidenceRule = z.object({
  type: z.enum(EVIDENCE_KINDS),
  minimumCount: z.number().int().min(1).max(50),
  visibility: z.enum(['internal', 'customer']).default('internal'),
});
export type RequiredEvidenceRule = z.infer<typeof requiredEvidenceRule>;
export const requiredEvidenceSchema = z.array(requiredEvidenceRule).max(10);

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const isoDate = z.iso.datetime({ offset: true });
/** The spec's example sends "normal"; any case is accepted. */
const priority = z.preprocess(
  (v) => (typeof v === 'string' ? v.toUpperCase() : v),
  z.enum(JOB_PRIORITIES),
);
export const reasonText = z.string().trim().min(3, 'too_short').max(1000);

/**
 * The version the editor last saw (spec §12 optimistic locking). When given and
 * the record has changed since, the server refuses the edit instead of silently
 * overwriting someone else's changes.
 */
export const editVersion = z.number().int().min(1).optional();

const scheduleOrder = (v: { scheduledStart?: string | null; scheduledEnd?: string | null }) =>
  !v.scheduledStart || !v.scheduledEnd || new Date(v.scheduledEnd) > new Date(v.scheduledStart);
const schedulePair = (v: { scheduledStart?: string | null; scheduledEnd?: string | null }) =>
  (v.scheduledStart == null) === (v.scheduledEnd == null);

export const createJobSchema = z
  .object({
    customerId: z.string().uuid(),
    siteId: z.string().uuid().nullable().optional(),
    jobTypeId: z.string().uuid().nullable().optional(),
    branchId: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1, 'required').max(200),
    description: optionalText(4000),
    instructions: optionalText(4000),
    materials: optionalText(2000),
    priority: priority.optional(),
    scheduledStart: isoDate.nullable().optional(),
    scheduledEnd: isoDate.nullable().optional(),
    estimatedMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
    billable: z.boolean().optional(),
    /** Shorthand from the spec's example: true = supervisor approval when no policy is given. */
    approvalRequired: z.boolean().optional(),
    approvalPolicy: z.enum(APPROVAL_POLICIES).optional(),
    checklistTemplateId: z.string().uuid().nullable().optional(),
    requiredEvidence: requiredEvidenceSchema.optional(),
    assigneeIds: z.array(z.string().uuid()).max(20).optional(),
    tasks: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    /** Answers to the company's own job fields (spec §9). */
    customFields: customFieldValuesSchema.optional(),
    /** Accept schedule clashes or out-of-hours work, with the reason recorded. */
    overrideReason: reasonText.optional(),
  })
  .refine(schedulePair, { path: ['scheduledEnd'], message: 'schedule_pair' })
  .refine(scheduleOrder, { path: ['scheduledEnd'], message: 'schedule_order' });
export type CreateJobInput = z.infer<typeof createJobSchema>;

export const updateJobSchema = z
  .object({
    title: z.string().trim().min(1, 'required').max(200),
    description: optionalText(4000),
    instructions: optionalText(4000),
    materials: optionalText(2000),
    priority,
    siteId: z.string().uuid().nullable(),
    branchId: z.string().uuid().nullable(),
    projectId: z.string().uuid().nullable(),
    scheduledStart: isoDate.nullable(),
    scheduledEnd: isoDate.nullable(),
    estimatedMinutes: z.number().int().min(1).max(10_080).nullable(),
    billable: z.boolean(),
    approvalPolicy: z.enum(APPROVAL_POLICIES),
    requiredEvidence: requiredEvidenceSchema,
    customFields: customFieldValuesSchema,
    overrideReason: reasonText,
    version: z.number().int().min(1),
  })
  .partial()
  .refine(
    (v) => Object.keys(v).some((k) => k !== 'overrideReason' && k !== 'version'),
    'nothing_to_update',
  )
  .refine(
    (v) => (v.scheduledStart === undefined) === (v.scheduledEnd === undefined) && schedulePair(v),
    { path: ['scheduledEnd'], message: 'schedule_pair' },
  )
  .refine(scheduleOrder, { path: ['scheduledEnd'], message: 'schedule_order' });
export type UpdateJobInput = z.infer<typeof updateJobSchema>;

const statusList = z
  .string()
  .transform((s) => s.split(',').filter(Boolean))
  .pipe(z.array(z.enum(JOB_STATUSES)).max(JOB_STATUSES.length));

export const jobListQuery = z
  .object({
    q: z.string().trim().max(100).optional(),
    status: statusList.optional(),
    customerId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().optional(),
    /** Only jobs assigned to the caller. */
    mine: z.enum(['true', 'false']).optional(),
    /** Scheduled window overlapping [from, to]. */
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine((q) => !q.from || !q.to || new Date(q.from) <= new Date(q.to), {
    path: ['to'],
    message: 'date_range',
  });
export type JobListQuery = z.infer<typeof jobListQuery>;

/**
 * Set who works on a job. The list replaces the current assignees: people left
 * out are removed (with the reason recorded), new people are added.
 */
export const assignmentSchema = z.object({
  userIds: z.array(z.string().uuid()).max(20),
  /** Required when anyone is removed or replaced (spec §6.4 reassignment with reason). */
  reason: reasonText.optional(),
  overrideReason: reasonText.optional(),
});
export type AssignmentInput = z.infer<typeof assignmentSchema>;

export const transitionSchema = z.object({
  to: z.enum(JOB_STATUSES),
  reason: reasonText.optional(),
  /** Submit or complete although a rule is unmet: needs job.close, recorded with the reason. */
  overrideReason: reasonText.optional(),
});
export type TransitionInput = z.infer<typeof transitionSchema>;

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'required').max(200),
  required: z.boolean().optional(),
});
export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1, 'required').max(200),
    status: z.enum(['OPEN', 'DONE']),
    required: z.boolean(),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const COMMENT_KINDS = ['COMMENT', 'ISSUE'] as const;
export const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'required').max(4000),
  /** ISSUE = "report a problem" from site; managers are notified. */
  kind: z.enum(COMMENT_KINDS).default('COMMENT'),
});

/** F7: check an assignment for clashes before saving it (the dispatch board's warning). */
export const scheduleCheckSchema = z
  .object({
    jobId: z.string().uuid().optional(),
    userIds: z.array(z.string().uuid()).min(1).max(20),
    scheduledStart: isoDate,
    scheduledEnd: isoDate,
  })
  .refine(scheduleOrder, { path: ['scheduledEnd'], message: 'schedule_order' });

/** F7 calendar and dispatch board: a window of at most 62 days. */
export const calendarQuery = z
  .object({
    from: isoDate,
    to: isoDate,
    userId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    /** Staff lanes: only people with this skill (spec §6.5). */
    skill: z.string().trim().min(1).max(40).optional(),
  })
  .refine((q) => new Date(q.to) > new Date(q.from), { path: ['to'], message: 'date_range' })
  .refine((q) => new Date(q.to).getTime() - new Date(q.from).getTime() <= 62 * 86_400_000, {
    path: ['to'],
    message: 'range_too_long',
  });
export type CalendarQuery = z.infer<typeof calendarQuery>;

/** Default working hours used for out-of-hours warnings (spec §6.5). Monday = 1 ... Sunday = 7. */
export const DEFAULT_WORKING_HOURS = {
  startMinute: 7 * 60,
  endMinute: 19 * 60,
  days: [1, 2, 3, 4, 5, 6],
};

/** Shown as J-1001. */
export function formatJobNumber(n: number) {
  return `J-${n}`;
}

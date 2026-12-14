import { z } from 'zod';
import { JOB_PRIORITIES } from '../constants/statuses';
import { CUSTOM_FIELD_KEY } from './custom-field';

/**
 * Workflow automation (spec §17 "Automation rule model"): a trigger, conditions,
 * actions, execution limits and a run history. Everything comes from the fixed
 * lists below. There is no code, no scripting and no outgoing web request, so a
 * rule can only do what a person with settings access could do by hand.
 */

/** What can start a rule, and the kind of record the rule then looks at. */
export const AUTOMATION_TRIGGERS = {
  'job.created': 'job',
  'job.assigned': 'job',
  'job.started': 'job',
  'job.submitted': 'job',
  'job.completed': 'job',
  'job.rework_required': 'job',
  'job.issue_reported': 'job',
  'job.cancelled': 'job',
  'approval.approved': 'job',
  'approval.rejected': 'job',
  'invoice.issued': 'invoice',
  'payment.recorded': 'invoice',
  'quote.accepted': 'quote',
  'quote.rejected': 'quote',
  'customer.created': 'customer',
  'request.created': 'customer',
} as const;
export type AutomationTrigger = keyof typeof AUTOMATION_TRIGGERS;
export type AutomationEntity = (typeof AUTOMATION_TRIGGERS)[AutomationTrigger];
export const AUTOMATION_TRIGGER_KEYS = Object.keys(AUTOMATION_TRIGGERS) as AutomationTrigger[];

/**
 * Facts a condition can test, per record kind. Jobs and customers can also test
 * their custom fields as "custom.<key>".
 */
export const AUTOMATION_FIELDS = {
  job: [
    'status',
    'priority',
    'jobType',
    'branch',
    'customer',
    'title',
    'billable',
    'approvalPolicy',
  ],
  invoice: ['status', 'total', 'balanceDue', 'customer'],
  quote: ['status', 'total', 'customer'],
  customer: ['customerType', 'name', 'status', 'requestKind'],
} as const satisfies Record<AutomationEntity, readonly string[]>;

export const AUTOMATION_OPERATORS = [
  'equals',
  'not_equals',
  'contains',
  'greater_than',
  'less_than',
  'is_set',
  'is_not_set',
] as const;
export type AutomationOperator = (typeof AUTOMATION_OPERATORS)[number];

/** Execution limits (spec §17: cap actions per run; prevent runaway rules). */
export const AUTOMATION_LIMITS = {
  rulesPerCompany: 25,
  conditionsPerRule: 5,
  actionsPerRule: 5,
  /** A rule that has run this many times in 24 hours is skipped until the count drops. */
  runsPerRulePerDay: 500,
  /** Failed runs are tried again up to this many times in all. */
  attempts: 3,
} as const;

/** Words a message may contain, filled in when the rule runs. */
export const AUTOMATION_PLACEHOLDERS = [
  '{{company.name}}',
  '{{customer.name}}',
  '{{job.number}}',
  '{{job.title}}',
  '{{invoice.number}}',
  '{{quote.number}}',
] as const;

const fieldName = z
  .string()
  .max(48)
  .refine(
    (f) => /^[a-zA-Z]+$/.test(f) || (f.startsWith('custom.') && CUSTOM_FIELD_KEY.test(f.slice(7))),
    {
      message: 'Unknown field',
    },
  );

export const automationConditionSchema = z
  .object({
    field: fieldName,
    operator: z.enum(AUTOMATION_OPERATORS),
    value: z.union([z.string().trim().max(200), z.number().finite(), z.boolean()]).optional(),
  })
  .refine((c) => c.operator === 'is_set' || c.operator === 'is_not_set' || c.value !== undefined, {
    message: 'Enter a value to compare with',
    path: ['value'],
  });
export type AutomationCondition = z.infer<typeof automationConditionSchema>;

export const AUTOMATION_RECIPIENTS = ['assignees', 'managers', 'role', 'user'] as const;

export const automationActionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('notify'),
      to: z.enum(AUTOMATION_RECIPIENTS),
      roleId: z.string().uuid().optional(),
      userId: z.string().uuid().optional(),
      message: z.string().trim().min(1).max(500),
    })
    .refine((a) => a.to !== 'role' || !!a.roleId, { message: 'Choose a role', path: ['roleId'] })
    .refine((a) => a.to !== 'user' || !!a.userId, { message: 'Choose a person', path: ['userId'] }),
  z.object({ type: z.literal('set_priority'), priority: z.enum(JOB_PRIORITIES) }),
  z.object({
    type: z.literal('add_task'),
    title: z.string().trim().min(1).max(200),
    required: z.boolean().default(false),
  }),
  z.object({
    type: z.literal('email_customer'),
    subject: z.string().trim().min(1).max(150),
    message: z.string().trim().min(1).max(2000),
  }),
]);
export type AutomationAction = z.infer<typeof automationActionSchema>;
export type AutomationActionType = AutomationAction['type'];

/** Actions that change a job only make sense when the rule looks at a job. */
export const JOB_ONLY_ACTIONS: readonly AutomationActionType[] = ['set_priority', 'add_task'];

function fieldsFit(trigger: AutomationTrigger, conditions: AutomationCondition[]) {
  const entity = AUTOMATION_TRIGGERS[trigger];
  const allowed = AUTOMATION_FIELDS[entity] as readonly string[];
  const customOk = entity === 'job' || entity === 'customer';
  return conditions.every((c) =>
    c.field.startsWith('custom.') ? customOk : allowed.includes(c.field),
  );
}

const ruleShape = z.object({
  name: z.string().trim().min(1).max(100),
  trigger: z.enum(AUTOMATION_TRIGGER_KEYS as [AutomationTrigger, ...AutomationTrigger[]]),
  conditions: z
    .array(automationConditionSchema)
    .max(AUTOMATION_LIMITS.conditionsPerRule)
    .default([]),
  actions: z.array(automationActionSchema).min(1).max(AUTOMATION_LIMITS.actionsPerRule),
  enabled: z.boolean().default(true),
});

export const automationRuleSchema = ruleShape
  .refine((r) => fieldsFit(r.trigger, r.conditions), {
    message: 'A condition uses a field this trigger does not have',
    path: ['conditions'],
  })
  .refine(
    (r) =>
      AUTOMATION_TRIGGERS[r.trigger] === 'job' ||
      r.actions.every((a) => !JOB_ONLY_ACTIONS.includes(a.type)),
    { message: 'This action only works with job triggers', path: ['actions'] },
  );
export type AutomationRuleInput = z.infer<typeof automationRuleSchema>;

/** Partial update; the whole rule is checked again on the server after merging. */
export const automationRuleUpdateSchema = ruleShape.partial();
export type AutomationRuleUpdateInput = z.infer<typeof automationRuleUpdateSchema>;

/** Dry run: what would this rule do for this record? Nothing is changed or sent. */
export const automationTestSchema = z.object({
  rule: automationRuleSchema,
  entityId: z.string().uuid().optional(),
});
export type AutomationTestInput = z.infer<typeof automationTestSchema>;

export const automationRunsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

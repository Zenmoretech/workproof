import { z } from 'zod';
import { JOB_PRIORITIES } from '../constants/statuses';
import { APPROVAL_POLICIES, requiredEvidenceSchema } from './job';

/** F6 job types and checklist templates (spec §9). */

export const CHECKLIST_RESPONSE_TYPES = [
  'CHECKBOX',
  'YES_NO',
  'TEXT',
  'NUMBER',
  'DATE',
  'SELECT',
] as const;
export type ChecklistResponseType = (typeof CHECKLIST_RESPONSE_TYPES)[number];

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

/** Whether evidence for a job type records where it was taken (spec §25: off, optional or required). */
export const LOCATION_CAPTURE = ['OFF', 'OPTIONAL', 'REQUIRED'] as const;
export type LocationCapture = (typeof LOCATION_CAPTURE)[number];

export const createJobTypeSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120),
  description: optionalText(1000),
  defaultDurationMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
  defaultPriority: z.enum(JOB_PRIORITIES).optional(),
  billableDefault: z.boolean().optional(),
  approvalPolicy: z.enum(APPROVAL_POLICIES).optional(),
  /** Any version id of the checklist new jobs of this type should use. */
  checklistTemplateId: z.string().uuid().nullable().optional(),
  requiredEvidence: requiredEvidenceSchema.optional(),
  locationCapture: z.enum(LOCATION_CAPTURE).optional(),
});
export type CreateJobTypeInput = z.infer<typeof createJobTypeSchema>;

export const updateJobTypeSchema = createJobTypeSchema
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateJobTypeInput = z.infer<typeof updateJobTypeSchema>;

export const checklistItemInput = z
  .object({
    section: optionalText(120),
    label: z.string().trim().min(1, 'required').max(300),
    responseType: z.enum(CHECKLIST_RESPONSE_TYPES).default('CHECKBOX'),
    required: z.boolean().default(true),
    evidenceRequired: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  })
  .refine((i) => i.responseType !== 'SELECT' || (i.options?.length ?? 0) >= 2, {
    path: ['options'],
    message: 'options_required',
  });
export type ChecklistItemInput = z.infer<typeof checklistItemInput>;

/** Create a template, or save its next version (templates are never edited in place). */
export const checklistTemplateSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120),
  jobTypeId: z.string().uuid().nullable().optional(),
  items: z.array(checklistItemInput).min(1, 'required').max(200),
});
export type ChecklistTemplateInput = z.infer<typeof checklistTemplateSchema>;

/** One answer on a job's checklist. The value must suit the item's type. */
export const checklistAnswerSchema = z.object({
  response: z.union([z.boolean(), z.number(), z.string().trim().max(2000), z.null()]),
  note: optionalText(1000),
});
export type ChecklistAnswerInput = z.infer<typeof checklistAnswerSchema>;

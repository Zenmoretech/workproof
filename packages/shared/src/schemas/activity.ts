import { z } from 'zod';

/** F4 audit and activity timeline request shapes (spec §20, §8, §13). */

/** Who or what made a change. "user" is a person in the app; "system" is automatic work. */
export const ACTIVITY_SOURCES = ['user', 'system', 'platform', 'integration'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

/** Kinds of record the log covers today; later features add job, evidence, invoice, ... */
export const ACTIVITY_ENTITY_TYPES = [
  'tenant',
  'branch',
  'user',
  'role',
  'invitation',
  'customer',
  'job',
  'job_type',
  'checklist',
  'quote',
  'invoice',
  'expense',
  'integration',
  'project',
  'service_plan',
  'custom_field',
  'automation_rule',
] as const;

const isoDate = z.iso.datetime({ offset: true });

/** Company-wide activity log: GET /activity. Cursor-paged, newest first. */
export const activityListQuery = z
  .object({
    entityType: z
      .string()
      .regex(/^[a-z_]{1,40}$/)
      .optional(),
    entityId: z.string().uuid().optional(),
    actorId: z.string().uuid().optional(),
    /** Exact actions ("role.created") or groups ("role"), up to five, comma-separated. */
    action: z
      .string()
      .regex(/^[a-z_]{1,40}(\.[a-z_]{1,60})?(,[a-z_]{1,40}(\.[a-z_]{1,60})?){0,4}$/)
      .optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((q) => !q.from || !q.to || new Date(q.from) <= new Date(q.to), {
    path: ['to'],
    message: 'date_range',
  })
  .refine((q) => !q.entityId || q.entityType, { path: ['entityType'], message: 'required' });
export type ActivityListQuery = z.infer<typeof activityListQuery>;

/** One record's timeline: GET /customers/:id/activity, /users/:id/activity, ... */
export const timelineQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type TimelineQuery = z.infer<typeof timelineQuery>;

/** Spec §8: history is never rewritten; a mistake gets a correction record. */
export const createCorrectionSchema = z.object({
  reason: z.string().trim().min(5, 'too_short').max(1000),
});
export type CreateCorrectionInput = z.infer<typeof createCorrectionSchema>;

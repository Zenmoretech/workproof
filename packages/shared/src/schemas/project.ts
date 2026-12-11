import { z } from 'zod';
import { EVIDENCE_TYPES, EVIDENCE_VISIBILITIES } from './evidence';
import { editVersion } from './job';

/** Projects, the evidence library and staff time (first-release gaps, spec §5 sitemap). */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid');
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(z.string().regex(/^\d{1,12}(\.\d{1,4})?$/, 'decimal_invalid'));

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export const PROJECT_STATUSES = ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

const datesInOrder = (v: { startDate?: string | null; endDate?: string | null }) =>
  !v.startDate || !v.endDate || v.startDate <= v.endDate;

export const createProjectSchema = z
  .object({
    customerId: z.string().uuid(),
    siteId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1, 'required').max(200),
    description: optionalText(4000),
    status: z.enum(PROJECT_STATUSES).optional(),
    startDate: day.nullable().optional(),
    endDate: day.nullable().optional(),
    budget: money.nullable().optional(),
  })
  .refine(datesInOrder, { path: ['endDate'], message: 'date_order' });
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    siteId: z.string().uuid().nullable(),
    name: z.string().trim().min(1, 'required').max(200),
    description: optionalText(4000),
    status: z.enum(PROJECT_STATUSES),
    startDate: day.nullable(),
    endDate: day.nullable(),
    budget: money.nullable(),
    version: editVersion,
  })
  .partial()
  .refine((v) => Object.keys(v).some((k) => k !== 'version'), 'nothing_to_update')
  .refine(datesInOrder, { path: ['endDate'], message: 'date_order' });
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const projectListQuery = z.object({
  status: z.enum(PROJECT_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// ---------------------------------------------------------------------------
// Evidence library (every job's evidence in one place)
// ---------------------------------------------------------------------------

export const evidenceLibraryQuery = z.object({
  jobId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  evidenceType: z.enum(EVIDENCE_TYPES).optional(),
  visibility: z.enum(EVIDENCE_VISIBILITIES).optional(),
  from: day.optional(),
  to: day.optional(),
  /** The id of the last item already shown (cursor pagination, spec §13). */
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(48),
});
export type EvidenceLibraryQuery = z.infer<typeof evidenceLibraryQuery>;

// ---------------------------------------------------------------------------
// Staff time (worked time from each job's start, pause, resume and submit)
// ---------------------------------------------------------------------------

export const timeQuery = z
  .object({ from: day, to: day })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'date_range' })
  .refine(
    (q) =>
      new Date(`${q.to}T00:00:00Z`).getTime() - new Date(`${q.from}T00:00:00Z`).getTime() <=
      62 * 86_400_000,
    { path: ['to'], message: 'range_too_long' },
  );
export type TimeQuery = z.infer<typeof timeQuery>;

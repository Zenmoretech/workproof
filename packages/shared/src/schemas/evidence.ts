import { z } from 'zod';
import { reasonText } from './job';

/** F10 evidence request shapes (spec §6.7, §8, §13). */

export const EVIDENCE_TYPES = [
  'BEFORE',
  'AFTER',
  'PROGRESS',
  'ISSUE',
  'DOCUMENT',
  'OTHER',
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export const EVIDENCE_VISIBILITIES = ['INTERNAL', 'CUSTOMER_VISIBLE'] as const;
export type EvidenceVisibility = (typeof EVIDENCE_VISIBILITIES)[number];
/** What the browser says about the file's origin. Shown as untrusted, never as proof. */
export const CAPTURE_SOURCES = ['CAMERA', 'GALLERY', 'UNKNOWN'] as const;

/** Step 1: ask for a short-lived upload URL. The file goes straight to storage. */
export const evidenceUploadUrlSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mediaType: z.string().trim().min(3).max(100),
  sizeBytes: z.number().int().min(1),
  evidenceType: z.enum(EVIDENCE_TYPES).default('OTHER'),
  visibility: z.enum(EVIDENCE_VISIBILITIES).default('INTERNAL'),
  caption: z.string().trim().max(500).nullable().optional(),
  checklistItemId: z.string().uuid().nullable().optional(),
  /** Untrusted metadata from the device. */
  clientCapturedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  captureSource: z.enum(CAPTURE_SOURCES).default('UNKNOWN'),
  /**
   * Untrusted: where the device says it was, sent only when the job type asks for
   * location and the person agreed (spec §8). Kept only for the company's retention period.
   */
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(100_000).nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type EvidenceUploadUrlInput = z.infer<typeof evidenceUploadUrlSchema>;

/** Step 2: the file is uploaded; the server checks it, hashes it and records receipt. */
export const evidenceCompleteSchema = z.object({ evidenceId: z.string().uuid() });

export const updateEvidenceSchema = z
  .object({
    visibility: z.enum(EVIDENCE_VISIBILITIES),
    caption: z.string().trim().max(500).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateEvidenceInput = z.infer<typeof updateEvidenceSchema>;

export const evidenceDeletionSchema = z.object({ reason: reasonText });
/** A manager's decision on a deletion request. */
export const evidenceDeletionDecisionSchema = z.object({
  approve: z.boolean(),
  reason: reasonText.optional(),
});

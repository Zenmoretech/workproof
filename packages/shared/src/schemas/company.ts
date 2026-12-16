import { z } from 'zod';
import {
  APP_LANGUAGES,
  BUSINESS_CATEGORIES,
  countrySchema,
  currencySchema,
  timeZoneSchema,
} from './auth';

/** PATCH /company — any subset of the company profile (spec F1 company setup). */
export const updateCompanySchema = z
  .object({
    name: z.string().trim().min(2, 'too_short').max(120),
    countryCode: countrySchema,
    timezone: timeZoneSchema,
    baseCurrency: currencySchema,
    defaultLanguage: z.enum(APP_LANGUAGES),
    businessCategory: z.enum(BUSINESS_CATEGORIES),
    /** Days to keep precise evidence locations (spec §8). */
    locationRetentionDays: z.number().int().min(1).max(3650),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

export const BRANCH_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

export const createBranchSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120),
  address: z.string().trim().max(500).optional(),
  /** Leave empty to use the company time zone. */
  timezone: timeZoneSchema.optional(),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;

export const updateBranchSchema = z
  .object({
    name: z.string().trim().min(1, 'required').max(120),
    address: z.string().trim().max(500).nullable(),
    timezone: timeZoneSchema.nullable(),
    status: z.enum(BRANCH_STATUSES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

/**
 * POST /company/closure — the owner asks to close the company account
 * (docs/legal/retention-schedule.md). The company name is typed again to confirm.
 */
export const closeCompanySchema = z.object({
  confirmName: z.string().trim().min(1, 'required').max(120),
  reason: z.string().trim().max(500).optional(),
});
export type CloseCompanyInput = z.infer<typeof closeCompanySchema>;

/** POST /auth/accept-terms — accept the current Terms of Service and Privacy Policy. */
export const acceptTermsSchema = z.object({ accept: z.literal(true, 'terms_required') });

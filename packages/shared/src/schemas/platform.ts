import { z } from 'zod';
import { MODULE_KEYS, type ModuleKey } from '../constants/modules';
import { reasonText } from './job';

/** F13 reports, F14 integrations, F15 AI, F16 platform administration. */

// ---------------------------------------------------------------------------
// F13 reports
// ---------------------------------------------------------------------------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid');

export const reportQuery = z
  .object({
    from: day,
    to: day,
    branchId: z.string().uuid().optional(),
    jobTypeId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().optional(),
    status: z.string().max(200).optional(),
    format: z.enum(['json', 'csv', 'pdf']).default('json'),
  })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'date_range' })
  .refine(
    (q) =>
      new Date(`${q.to}T00:00:00Z`).getTime() - new Date(`${q.from}T00:00:00Z`).getTime() <=
      366 * 86_400_000,
    { path: ['to'], message: 'range_too_long' },
  );
export type ReportQuery = z.infer<typeof reportQuery>;

// ---------------------------------------------------------------------------
// F14 integrations
// ---------------------------------------------------------------------------

/**
 * The integration catalogue (spec §15). `fields` are the secrets or settings a
 * company enters; `secret` fields are stored encrypted and never shown again.
 * `ready` says whether WorkProof already uses the connection, or only stores it.
 */
/**
 * What each connection asks for. Secret fields are sealed and never shown again;
 * `choices` fields are picked from a list; `optional` fields may stay empty.
 * Every connection is off until the company connects it.
 */
export const INTEGRATIONS = {
  // Stored for now; WorkProof sends through the platform's own mail service until this is wired.
  email: {
    category: 'messaging',
    ready: false,
    fields: [
      { key: 'smtpUrl', secret: true },
      { key: 'fromAddress', secret: false },
    ],
  },
  /** Any provider that signs its messages the WorkProof way (HMAC, see the API docs). */
  payments: {
    category: 'payments',
    ready: true,
    fields: [
      { key: 'providerName', secret: false },
      { key: 'webhookSecret', secret: true },
    ],
  },
  /** Card payments through Stripe Checkout. */
  stripe: {
    category: 'payments',
    ready: true,
    fields: [
      { key: 'secretKey', secret: true },
      { key: 'webhookSecret', secret: true },
    ],
  },
  /** Card and bank payments through PayHere (Sri Lanka). */
  payhere: {
    category: 'payments',
    ready: true,
    fields: [
      { key: 'merchantId', secret: false },
      { key: 'mode', secret: false, choices: ['sandbox', 'live'] },
      { key: 'merchantSecret', secret: true },
    ],
  },
  /** WhatsApp Business (Cloud API): one approved template with one body variable. */
  whatsapp: {
    category: 'messaging',
    ready: true,
    fields: [
      { key: 'phoneNumberId', secret: false },
      { key: 'templateName', secret: false },
      { key: 'templateLanguage', secret: false },
      { key: 'accessToken', secret: true },
    ],
  },
  sms: {
    category: 'messaging',
    ready: true,
    fields: [
      { key: 'service', secret: false, choices: ['notifylk', 'twilio'] },
      { key: 'accountId', secret: false },
      { key: 'senderId', secret: false },
      { key: 'apiKey', secret: true },
    ],
  },
  /** Google Maps: turns site addresses into map points. */
  maps: { category: 'location', ready: true, fields: [{ key: 'apiKey', secret: true }] },
  /** Personal calendar feeds (iCalendar): nothing to fill in, just switched on. */
  calendar: { category: 'scheduling', ready: true, fields: [] },
  /** Invoice files for Xero or QuickBooks. */
  accounting: {
    category: 'finance',
    ready: true,
    fields: [
      { key: 'format', secret: false, choices: ['xero', 'quickbooks'] },
      { key: 'salesAccount', secret: false, optional: true },
      { key: 'taxType', secret: false, optional: true },
    ],
  },
  /** The company's own AI provider (spec §16). Kept under the key 'openai' for old connections. */
  openai: {
    category: 'ai',
    ready: true,
    fields: [
      { key: 'aiService', secret: false, choices: ['openai', 'anthropic'], optional: true },
      { key: 'apiKey', secret: true },
      { key: 'model', secret: false, optional: true },
    ],
  },
} as const satisfies Record<
  string,
  {
    category: string;
    ready: boolean;
    fields: readonly {
      key: string;
      secret: boolean;
      choices?: readonly string[];
      optional?: boolean;
    }[];
  }
>;
export type IntegrationKey = keyof typeof INTEGRATIONS;
export const INTEGRATION_KEYS = Object.keys(INTEGRATIONS) as IntegrationKey[];

export const connectIntegrationSchema = z.object({
  values: z.record(z.string(), z.string().trim().max(2000)),
});

/** The card payment providers a customer can pay through, in the order they are offered. */
export const CHECKOUT_PROVIDERS = ['payhere', 'stripe'] as const;
export type CheckoutProvider = (typeof CHECKOUT_PROVIDERS)[number];

/** Integrations whose settings can be tried from the settings page. */
export const TESTABLE_INTEGRATIONS = ['sms', 'whatsapp', 'maps', 'stripe'] as const;
export const integrationTestSchema = z.object({
  /** Where a test message goes (SMS and WhatsApp). */
  to: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{6,24}$/, 'phone_invalid')
    .optional(),
});

export const ACCOUNTING_FORMATS = ['xero', 'quickbooks'] as const;
export const accountingExportQuery = z
  .object({
    from: day,
    to: day,
    format: z.enum(ACCOUNTING_FORMATS).optional(),
  })
  .refine((q) => q.from <= q.to, { message: 'from_after_to', path: ['to'] });
export type AccountingExportQuery = z.infer<typeof accountingExportQuery>;

// ---------------------------------------------------------------------------
// F15 AI
// ---------------------------------------------------------------------------

export const aiReportSummarySchema = z.object({ from: day, to: day });

/**
 * AI features a company can switch on one by one (spec §16). Every one is
 * draft-only: a person confirms before anything is saved, sent or changed.
 * `needsModel` ones send data to the company's AI provider; the others are
 * rules that run inside WorkProof and send nothing out.
 */
export const AI_FEATURES = {
  report_summary: { needsModel: true },
  job_draft: { needsModel: true },
  quote_suggest: { needsModel: true },
  photo_check: { needsModel: true },
  ask: { needsModel: true },
  dispatch: { needsModel: false },
  anomalies: { needsModel: false },
} as const;
export type AiFeature = keyof typeof AI_FEATURES;
export const AI_FEATURE_KEYS = Object.keys(AI_FEATURES) as AiFeature[];
export const AI_SERVICES = ['openai', 'anthropic'] as const;

export const aiSettingsSchema = z.object({
  features: z.array(z.enum(AI_FEATURE_KEYS as [AiFeature, ...AiFeature[]])).max(20),
});
const said = z.string().trim().min(3, 'too_short').max(2000, 'too_long');
export const aiJobDraftSchema = z.object({ text: said });
export const aiQuoteSuggestSchema = z.object({ text: said });
export const aiAskSchema = z.object({
  question: z.string().trim().min(3, 'too_short').max(300, 'too_long'),
});
export const aiDispatchSchema = z.object({ jobId: z.string().uuid() });
export const aiAnomalyQuery = z
  .object({ from: day, to: day })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'date_range' })
  .refine(
    (q) =>
      new Date(`${q.to}T00:00:00Z`).getTime() - new Date(`${q.from}T00:00:00Z`).getTime() <=
      366 * 86_400_000,
    { path: ['to'], message: 'range_too_long' },
  );

// ---------------------------------------------------------------------------
// F16 platform
// ---------------------------------------------------------------------------

const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .pipe(z.string().regex(/^\d{1,12}(\.\d{1,4})?$/));

export const planSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().trim().min(1).max(80),
  priceMonthly: money,
  currency: z.string().regex(/^[A-Z]{3}$/),
  limits: z.object({
    users: z.number().int().min(1).nullable().optional(),
    jobsPerMonth: z.number().int().min(1).nullable().optional(),
    storageGb: z.number().int().min(1).nullable().optional(),
  }),
  modules: z.array(z.enum(MODULE_KEYS as [ModuleKey, ...ModuleKey[]])).min(1),
  active: z.boolean().default(true),
});
export type PlanInput = z.infer<typeof planSchema>;

export const SUBSCRIPTION_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED'] as const;
export const setSubscriptionSchema = z.object({
  planId: z.string().uuid(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  currentPeriodEnd: z.iso.datetime({ offset: true }),
});

export const tenantStatusSchema = z.object({ reason: reasonText });

/** POST /admin/tenants/:id/legal-hold — pause (or resume) all automatic deletion for a company. */
export const legalHoldSchema = z.object({ on: z.boolean(), reason: reasonText });
export type LegalHoldInput = z.infer<typeof legalHoldSchema>;

export const supportAccessRequestSchema = z.object({
  tenantId: z.string().uuid(),
  reason: reasonText,
  /** How long, once approved. At most 4 hours. */
  hours: z.number().int().min(1).max(4).default(1),
});
export const supportAccessDecisionSchema = z.object({ approve: z.boolean() });

export const featureFlagSchema = z.object({
  description: z.string().trim().min(1).max(200),
  enabled: z.boolean(),
  tenantIds: z.array(z.string().uuid()).max(500).default([]),
});

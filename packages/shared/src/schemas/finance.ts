import { z } from 'zod';
import { editVersion, reasonText } from './job';

/** F12 quotes, invoices, payments and expenses (spec §6.9). Money travels as decimal strings. */

const decimal = (max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(/^\d{1,12}(\.\d{1,4})?$/, 'decimal_invalid'))
    .refine((v) => Number(v) <= max, 'too_large');
const percent = decimal(100);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid');

export const lineInput = z.object({
  description: z.string().trim().min(1, 'required').max(500),
  quantity: decimal(1_000_000_000).refine((v) => Number(v) > 0, 'must_be_positive'),
  unitPrice: decimal(1_000_000_000_000),
  discountPercent: percent.optional(),
  taxRate: percent.optional(),
});
export type LineInput = z.infer<typeof lineInput>;

const documentBase = {
  customerId: z.string().uuid(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  lines: z.array(lineInput).min(1, 'required').max(200),
  terms: z.string().trim().max(4000).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
};

export const QUOTE_STATUSES_ALL = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
] as const;

export const createQuoteSchema = z.object({
  ...documentBase,
  validUntil: day.nullable().optional(),
});
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export const updateQuoteSchema = createQuoteSchema
  .omit({ customerId: true })
  .partial()
  .extend({ version: editVersion });
export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;

export const quoteDecisionSchema = z.object({
  note: z.string().trim().max(1000).nullable().optional(),
});
export const convertQuoteSchema = z.object({ to: z.enum(['job', 'invoice']) });

export const INVOICE_STATUSES_ALL = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const;

export const createInvoiceSchema = z.object({
  ...documentBase,
  jobId: z.string().uuid().nullable().optional(),
  dueAt: day.nullable().optional(),
});
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export const updateInvoiceSchema = createInvoiceSchema
  .omit({ customerId: true, jobId: true })
  .partial()
  .extend({ version: editVersion });
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

export const issueInvoiceSchema = z.object({ dueAt: day.nullable().optional() });
export const voidInvoiceSchema = z.object({ reason: reasonText });

export const PAYMENT_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'CARD',
  'CHEQUE',
  'ONLINE',
  'OTHER',
] as const;

/** Never card numbers: card payments go through a provider's hosted checkout (spec §6.9). */
export const recordPaymentSchema = z.object({
  amount: decimal(1_000_000_000_000).refine((v) => Number(v) > 0, 'must_be_positive'),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).nullable().optional(),
  paidAt: z.iso.datetime({ offset: true }),
  note: z.string().trim().max(500).nullable().optional(),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export const reversePaymentSchema = z.object({ reason: reasonText });

export const EXPENSE_CATEGORIES = [
  'MATERIALS',
  'TRAVEL',
  'FUEL',
  'EQUIPMENT',
  'SUBCONTRACTOR',
  'MEALS',
  'OTHER',
] as const;

export const createExpenseSchema = z.object({
  jobId: z.string().uuid().nullable().optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().max(500).nullable().optional(),
  amount: decimal(1_000_000_000_000).refine((v) => Number(v) > 0, 'must_be_positive'),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  occurredAt: day,
});
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export const expenseDecisionSchema = z
  .object({ approve: z.boolean(), reason: z.string().trim().max(1000).optional() })
  .refine((d) => d.approve || (d.reason?.length ?? 0) >= 3, {
    path: ['reason'],
    message: 'reason_required',
  });

export const taxRateSchema = z.object({
  name: z.string().trim().min(1, 'required').max(80),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  ratePercent: percent,
  validFrom: day,
  validTo: day.nullable().optional(),
});
export type TaxRateInput = z.infer<typeof taxRateSchema>;

export const financeListQuery = z.object({
  status: z.string().max(100).optional(),
  customerId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type FinanceListQuery = z.infer<typeof financeListQuery>;

/** Signed payment provider event (hosted checkout / gateway webhook). */
export const paymentWebhookSchema = z.object({
  eventId: z.string().min(1).max(200),
  type: z.literal('payment.succeeded'),
  invoiceId: z.string().uuid(),
  amount: decimal(1_000_000_000_000).refine((v) => Number(v) > 0, 'must_be_positive'),
  currency: z.string().regex(/^[A-Z]{3}$/),
  reference: z.string().max(120).optional(),
  paidAt: z.iso.datetime({ offset: true }),
});
export type PaymentWebhookInput = z.infer<typeof paymentWebhookSchema>;

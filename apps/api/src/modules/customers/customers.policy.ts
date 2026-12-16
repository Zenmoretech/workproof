import type { Customer } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { onLegalHold } from '../retention/retention.service';

/** Rules for changing customers (spec §6.3). */

/** Personal-data fields: the audit log records that they changed, not their values. */
export const PERSONAL_FIELDS = new Set(['email', 'phone', 'billingAddress', 'name']);

/** An anonymised customer keeps its history but can no longer be edited. */
export function assertNotAnonymized(c: Pick<Customer, 'anonymizedAt'>) {
  if (c.anonymizedAt) {
    throw new AppError(
      'CONFLICT',
      'This customer was anonymised. Their history is kept, but the record cannot be changed.',
    );
  }
}

/**
 * Whether the company's records must be kept unchanged (spec §6.3 "subject to
 * legal retention"). While platform staff have the company on legal hold, a
 * customer cannot be anonymised. Invoices and payments keep their amounts
 * either way: anonymising only removes personal details.
 */
export async function assertNoRetentionHold(tenantId: string) {
  if (await onLegalHold(tenantId)) {
    throw new AppError(
      'CONFLICT',
      'This company is on legal hold, so customer records cannot be anonymised right now.',
    );
  }
}

/**
 * Spreadsheet-safe CSV cell: quotes, and neutralises values starting with
 * = + - @ that spreadsheet apps would run as formulas (CSV injection).
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Mirrors of the API's finance shapes (apps/api quotes/invoices/expenses services). */

export interface DocLine {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
}

interface DocBase {
  id: string;
  number: string | null;
  customer: { id: string; name: string };
  currency: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  total: string;
  terms: string | null;
  notes: string | null;
  createdAt: string;
  lines: DocLine[];
}

export interface Quote extends DocBase {
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED';
  validUntil: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  jobId: string | null;
  invoiceId: string | null;
}

export interface Payment {
  id: string;
  amount: string;
  method: string;
  reference: string | null;
  paidAt: string;
  source: 'MANUAL' | 'WEBHOOK';
  recordedBy: { id: string; name: string | null } | null;
  reversesId: string | null;
  reversed: boolean;
  note: string | null;
}

export interface Invoice extends DocBase {
  /** The customer pay page, when the company takes payments online and something is owed. */
  payUrl?: string | null;
  status: 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID' | 'OVERDUE';
  customer: { id: string; name: string; billingAddress?: string | null };
  job: { id: string; number: string; title: string } | null;
  quoteId: string | null;
  amountPaid: string;
  balanceDue: string;
  issuedAt: string | null;
  dueAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  payments: Payment[];
}

export interface Expense {
  id: string;
  category: string;
  description: string | null;
  amount: string;
  currency: string;
  occurredAt: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  job: { id: string; number: string; title: string } | null;
  submittedBy: { id: string; name: string | null } | null;
  approvedBy: { id: string; name: string | null } | null;
  decidedAt: string | null;
  decisionReason: string | null;
}

export interface TaxRate {
  id: string;
  name: string;
  countryCode: string;
  ratePercent: string;
  validFrom: string;
  validTo: string | null;
  current: boolean;
}

import type { JobStatus } from '@workproof/shared';

/** Mirrors of the API's /portal/* responses (apps/api modules/portal). */

export interface PortalSummary {
  company: string;
  timeZone: string;
  customer: string;
  counts: {
    openJobs: number;
    waitingApprovals: number;
    unpaidInvoices: number;
    openRequests: number;
  };
}

export interface PortalJob {
  id: string;
  number: string;
  title: string;
  status: JobStatus;
  site: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  completedAt: string | null;
}

export interface PortalEvidence {
  id: string;
  mediaType: string;
  caption: string | null;
  evidenceType: string;
  receivedAt: string | null;
  url: string;
}

export interface PortalJobDetail extends Omit<PortalJob, 'site'> {
  description: string | null;
  site: { label: string; address: string } | null;
  startedAt: string | null;
  tasks: { title: string; status: string }[];
  approvals: { id: string; status: string; requestedAt: string }[];
  evidence: PortalEvidence[];
}

export interface PortalApproval {
  id: string;
  jobId: string;
  status: string;
  requestVersion: number;
  summary: { jobNumber: string; title: string };
  requestedAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  comment: string | null;
}

export interface PortalApprovalView {
  id: string;
  jobId: string;
  company: string;
  status: string;
  comment: string | null;
  decidedAt: string | null;
  requestedAt: string;
  requestVersion: number;
  summary: {
    jobNumber: string;
    title: string;
    completedTasks: string[];
    checklist: { name: string; answered: number; total: number } | null;
  };
  customer: string;
  site: { label: string; address: string } | null;
  evidence: PortalEvidence[];
}

export interface PortalLine {
  description: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

export interface PortalQuote {
  id: string;
  number: string;
  status: string;
  currency: string;
  subtotal: string;
  taxTotal: string;
  total: string;
  validUntil: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  terms: string | null;
  lines: PortalLine[];
}

export interface PortalInvoice {
  id: string;
  number: string | null;
  status: string;
  currency: string;
  subtotal: string;
  taxTotal: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  issuedAt: string | null;
  dueAt: string | null;
  terms: string | null;
  job: string | null;
  lines: PortalLine[];
  /** The pay page, when the company takes payments online and something is owed. */
  payPath: string | null;
}

export interface PortalPayment {
  id: string;
  amount: string;
  currency: string;
  method: string;
  reference: string | null;
  paidAt: string;
  reversal: boolean;
  invoice: string | null;
}

export interface CustomerRequest {
  id: string;
  kind: 'SERVICE' | 'SUPPORT';
  subject: string;
  details: string;
  siteId: string | null;
  preferredDate: string | null;
  status: 'OPEN' | 'CLOSED' | 'DECLINED';
  response: string | null;
  respondedAt: string | null;
  createdAt: string;
}

export interface PortalSite {
  id: string;
  label: string;
  address: string;
}

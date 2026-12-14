import { prisma, withTenant } from '@workproof/db';
import { formatJobNumber, type CustomerRequestInput } from '@workproof/shared';
import { storage } from '../../adapters/storage/s3';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { activeMembersWith } from '../../common/members';
import type { PortalContext } from '../../types/express';
import { formatInvoiceNumber, displayStatus } from '../invoices/invoices.service';
import { money, today } from '../invoices/documents';
import { deliverNotifications, queueNotifications } from '../notifications/notifications.service';
import { checkoutProvider, payToken } from '../online-payments/online-payments.service';
import { formatQuoteNumber } from '../quotes/quotes.service';

/**
 * The customer portal (spec §5, F11): what a signed-in customer sees. Every query
 * is limited to the caller's own customer record, inside their company (RLS).
 * Drafts, internal notes and internal evidence are never shown.
 */

type P = PortalContext;

/** Jobs a customer may see: not drafts, not archived. */
const visibleJob = (p: P) => ({
  customerId: p.customerId,
  status: { notIn: ['DRAFT', 'ARCHIVED'] as ('DRAFT' | 'ARCHIVED')[] },
});

const lineDto = (
  l: { description: string; quantity: unknown; unitPrice: unknown; lineTotal: unknown },
  currency: string,
) => ({
  description: l.description,
  quantity: String(l.quantity),
  unitPrice: money(l.unitPrice as string, currency),
  lineTotal: money(l.lineTotal as string, currency),
});

/** GET /portal/summary: the customer's home page. */
export async function summary(p: P) {
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { id: p.tenantId },
    select: { name: true, timezone: true },
  });
  return withTenant(p.tenantId, async (tx) => {
    const [customer, openJobs, waiting, unpaid, openRequests] = await Promise.all([
      tx.customer.findUniqueOrThrow({
        where: { id: p.customerId },
        select: { name: true },
      }),
      tx.job.count({
        where: {
          ...visibleJob(p),
          status: { notIn: ['DRAFT', 'ARCHIVED', 'COMPLETED', 'CANCELLED'] },
        },
      }),
      tx.approval.count({
        where: {
          approverType: 'CUSTOMER',
          status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
          job: { customerId: p.customerId },
        },
      }),
      tx.invoice.count({
        where: { customerId: p.customerId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
      }),
      tx.customerRequest.count({ where: { customerId: p.customerId, status: 'OPEN' } }),
    ]);
    return {
      company: tenant.name,
      timeZone: tenant.timezone,
      customer: customer.name,
      counts: { openJobs, waitingApprovals: waiting, unpaidInvoices: unpaid, openRequests },
    };
  });
}

/** GET /portal/jobs: the customer's jobs, newest first. */
export function listJobs(p: P) {
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.job.findMany({
      where: visibleJob(p),
      include: { site: { select: { label: true } } },
      orderBy: [{ scheduledStart: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 200,
    });
    return rows.map((j) => ({
      id: j.id,
      number: formatJobNumber(j.jobNumber),
      title: j.title,
      status: j.status,
      site: j.site?.label ?? null,
      scheduledStart: j.scheduledStart?.toISOString() ?? null,
      scheduledEnd: j.scheduledEnd?.toISOString() ?? null,
      completedAt: j.completedAt?.toISOString() ?? null,
    }));
  });
}

/** GET /portal/jobs/:id: one job, its tasks and the evidence shared with the customer. */
export function getJob(p: P, id: string) {
  return withTenant(p.tenantId, async (tx) => {
    const j = await tx.job.findFirst({
      where: { id, ...visibleJob(p) },
      include: {
        site: { select: { label: true, address: true } },
        tasks: { orderBy: { sortOrder: 'asc' }, select: { title: true, status: true } },
        evidence: {
          where: { status: 'AVAILABLE', deletedAt: null, visibility: 'CUSTOMER_VISIBLE' },
          orderBy: { receivedAt: 'asc' },
        },
        approvals: {
          where: { approverType: 'CUSTOMER', status: { not: 'CANCELLED' } },
          orderBy: { requestedAt: 'desc' },
          select: { id: true, status: true, requestedAt: true },
        },
      },
    });
    if (!j) throw AppError.notFound('Job');
    return {
      id: j.id,
      number: formatJobNumber(j.jobNumber),
      title: j.title,
      description: j.description,
      status: j.status,
      site: j.site,
      scheduledStart: j.scheduledStart?.toISOString() ?? null,
      scheduledEnd: j.scheduledEnd?.toISOString() ?? null,
      startedAt: j.startedAt?.toISOString() ?? null,
      completedAt: j.completedAt?.toISOString() ?? null,
      tasks: j.tasks,
      approvals: j.approvals.map((a) => ({
        id: a.id,
        status: a.status,
        requestedAt: a.requestedAt.toISOString(),
      })),
      evidence: await Promise.all(
        j.evidence.map(async (f) => ({
          id: f.id,
          mediaType: f.mediaType,
          caption: f.caption,
          evidenceType: f.evidenceType,
          receivedAt: f.receivedAt?.toISOString() ?? null,
          url: await storage.downloadUrl(f.objectKey, {
            contentType: f.mediaType,
            fileName: f.fileName,
            ttlSeconds: 15 * 60,
          }),
        })),
      ),
    };
  });
}

/** GET /portal/quotes: quotes sent to the customer (drafts stay private). */
export function listQuotes(p: P) {
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.quote.findMany({
      where: { customerId: p.customerId, status: { not: 'DRAFT' } },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const now = today();
    return rows.map((q) => ({
      id: q.id,
      number: formatQuoteNumber(q.quoteNumber),
      status: q.status === 'SENT' && q.validUntil && q.validUntil < now ? 'EXPIRED' : q.status,
      currency: q.currency,
      subtotal: money(q.subtotal, q.currency),
      taxTotal: money(q.taxTotal, q.currency),
      total: money(q.total, q.currency),
      validUntil: q.validUntil?.toISOString().slice(0, 10) ?? null,
      sentAt: q.sentAt?.toISOString() ?? null,
      decidedAt: q.decidedAt?.toISOString() ?? null,
      decisionNote: q.decisionNote,
      terms: q.terms,
      lines: q.lines.map((l) => lineDto(l, q.currency)),
    }));
  });
}

/** POST /portal/quotes/:id/accept|reject: the customer's own answer to a sent quote. */
export async function decideQuote(
  p: P,
  id: string,
  decision: 'accept' | 'reject',
  note: string | null,
  requestId: string,
) {
  await withTenant(p.tenantId, async (tx) => {
    const q = await tx.quote.findFirst({ where: { id, customerId: p.customerId } });
    if (!q || q.status === 'DRAFT') throw AppError.notFound('Quote');
    const expired = q.validUntil !== null && q.validUntil < today();
    if (q.status !== 'SENT' || (decision === 'accept' && expired)) {
      throw new AppError('INVALID_TRANSITION', 'This quote can no longer be answered.');
    }
    const status = decision === 'accept' ? 'ACCEPTED' : 'REJECTED';
    const { count } = await tx.quote.updateMany({
      where: { id: q.id, status: 'SENT' },
      data: { status, decidedAt: new Date(), decisionNote: note, version: { increment: 1 } },
    });
    if (count !== 1)
      throw new AppError('CONFLICT', 'This quote was just changed. Refresh and try again.');
    await recordActivity(tx, {
      tenantId: p.tenantId,
      actorId: p.userId,
      entityType: 'quote',
      entityId: q.id,
      action: decision === 'accept' ? 'quote.accepted' : 'quote.rejected',
      before: { status: q.status },
      after: { status, via: 'portal' },
      reason: note,
      requestId,
    });
  });
  return (await listQuotes(p)).find((q) => q.id === id)!;
}

/** GET /portal/invoices: issued invoices (drafts stay private). */
export async function listInvoices(p: P) {
  const canPay = !!(await checkoutProvider(p.tenantId));
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.invoice.findMany({
      where: { customerId: p.customerId, status: { not: 'DRAFT' } },
      include: {
        lines: { orderBy: { sortOrder: 'asc' } },
        job: { select: { jobNumber: true, title: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 200,
    });
    return rows.map((i) => ({
      id: i.id,
      number: formatInvoiceNumber(i.invoiceNumber),
      status: displayStatus(i),
      currency: i.currency,
      subtotal: money(i.subtotal, i.currency),
      taxTotal: money(i.taxTotal, i.currency),
      total: money(i.total, i.currency),
      amountPaid: money(i.amountPaid, i.currency),
      balanceDue: money(i.balanceDue, i.currency),
      issuedAt: i.issuedAt?.toISOString() ?? null,
      dueAt: i.dueAt?.toISOString().slice(0, 10) ?? null,
      terms: i.terms,
      job: i.job ? `${formatJobNumber(i.job.jobNumber)} ${i.job.title}` : null,
      lines: i.lines.map((l) => lineDto(l, i.currency)),
      /** The pay page, when the company takes online payments and something is owed. */
      payPath:
        canPay &&
        (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') &&
        Number(i.balanceDue) > 0
          ? `/pay/${payToken(p.tenantId, i.id)}`
          : null,
    }));
  });
}

/** GET /portal/payments: payments recorded against the customer's invoices. */
export function listPayments(p: P) {
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.payment.findMany({
      where: { invoice: { customerId: p.customerId, status: { not: 'DRAFT' } } },
      include: { invoice: { select: { invoiceNumber: true } } },
      orderBy: { paidAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => ({
      id: r.id,
      amount: money(r.amount, r.currency),
      currency: r.currency,
      method: r.method,
      reference: r.reference,
      paidAt: r.paidAt.toISOString(),
      reversal: r.reversesId !== null,
      invoice: formatInvoiceNumber(r.invoice.invoiceNumber),
    }));
  });
}

/** GET /portal/sites: the customer's sites, for the request form. */
export function listSites(p: P) {
  return withTenant(p.tenantId, (tx) =>
    tx.customerSite.findMany({
      where: { customerId: p.customerId, status: 'ACTIVE' },
      select: { id: true, label: true, address: true },
      orderBy: { label: 'asc' },
    }),
  );
}

type RequestRow = {
  id: string;
  kind: string;
  subject: string;
  details: string;
  siteId: string | null;
  preferredDate: Date | null;
  status: string;
  response: string | null;
  respondedAt: Date | null;
  createdAt: Date;
};

export const requestDto = (r: RequestRow) => ({
  id: r.id,
  kind: r.kind,
  subject: r.subject,
  details: r.details,
  siteId: r.siteId,
  preferredDate: r.preferredDate?.toISOString().slice(0, 10) ?? null,
  status: r.status,
  response: r.response,
  respondedAt: r.respondedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

/** GET /portal/requests: the customer's service requests and support messages. */
export function listRequests(p: P) {
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.customerRequest.findMany({
      where: { customerId: p.customerId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(requestDto);
  });
}

/** POST /portal/requests: a new request; the people who manage customers are told. */
export async function createRequest(p: P, input: CustomerRequestInput, requestId: string) {
  const { dto, ids } = await withTenant(p.tenantId, async (tx) => {
    if (input.siteId) {
      const site = await tx.customerSite.findFirst({
        where: { id: input.siteId, customerId: p.customerId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!site) {
        throw new AppError('VALIDATION_ERROR', 'Choose one of your sites.', [
          { field: 'siteId', issue: 'not_found' },
        ]);
      }
    }
    const row = await tx.customerRequest.create({
      data: {
        tenantId: p.tenantId,
        customerId: p.customerId,
        portalAccountId: p.portalAccountId,
        kind: input.kind,
        subject: input.subject,
        details: input.details,
        siteId: input.siteId ?? null,
        preferredDate: input.preferredDate ? new Date(`${input.preferredDate}T00:00:00Z`) : null,
      },
    });
    const customer = await tx.customer.findUniqueOrThrow({
      where: { id: p.customerId },
      select: { name: true },
    });
    await recordActivity(tx, {
      tenantId: p.tenantId,
      actorId: p.userId,
      entityType: 'customer',
      entityId: p.customerId,
      action: 'request.created',
      after: { requestId: row.id, kind: row.kind },
      requestId,
    });
    const managers = await activeMembersWith(p.tenantId, ['customer.update'], null, tx);
    const ids = await queueNotifications(tx, {
      tenantId: p.tenantId,
      eventType: 'customer.request_received',
      userIds: managers,
      payload: { title: row.subject, reason: row.details.slice(0, 300), actorName: customer.name },
      dedupeKey: `customer-request:${row.id}`,
    });
    return { dto: requestDto(row), ids };
  });
  await deliverNotifications(p.tenantId, ids);
  return dto;
}

import { Prisma, withTenant } from '@workproof/db';
import { AppError } from '../../common/errors/app-error';
import type { AuthContext } from '../../types/express';
import { formatInvoiceNumber } from '../invoices/invoices.service';
import { money } from '../invoices/documents';
import { jobScope } from '../jobs/jobs.policy';
import { formatQuoteNumber } from '../quotes/quotes.service';

/**
 * A customer's history (spec §6.3: "display job, quote, invoice, payment and
 * complaint history"). Each part is included only for people allowed to see
 * that kind of record; jobs follow the person's own job scope (AC-04).
 * Complaints are the customer's own rejections and questions on approval requests.
 */
const RECENT = 5;
const has = (auth: AuthContext, ...p: string[]) =>
  p.some((x) => (auth.permissions as ReadonlySet<string>).has(x));

export async function history(auth: AuthContext, customerId: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw AppError.notFound('Customer');

    const canJobs = has(auth, 'job.read', 'job.read_assigned');
    const canQuotes = has(auth, 'quote.read', 'quote.create');
    const canInvoices = has(auth, 'invoice.read', 'invoice.issue', 'payment.record');
    const jobWhere = canJobs ? { AND: [jobScope(auth), { customerId }] } : null;

    const [jobs, jobCount, quotes, quoteCount, invoices, invoiceCount, owed, payments, complaints] =
      await Promise.all([
        jobWhere
          ? tx.job.findMany({
              where: jobWhere,
              select: {
                id: true,
                jobNumber: true,
                title: true,
                status: true,
                scheduledStart: true,
              },
              orderBy: { createdAt: 'desc' },
              take: RECENT,
            })
          : null,
        jobWhere ? tx.job.count({ where: jobWhere }) : 0,
        canQuotes
          ? tx.quote.findMany({
              where: { customerId },
              select: {
                id: true,
                quoteNumber: true,
                status: true,
                total: true,
                currency: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
              take: RECENT,
            })
          : null,
        canQuotes ? tx.quote.count({ where: { customerId } }) : 0,
        canInvoices
          ? tx.invoice.findMany({
              where: { customerId },
              select: {
                id: true,
                invoiceNumber: true,
                status: true,
                total: true,
                balanceDue: true,
                currency: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
              take: RECENT,
            })
          : null,
        canInvoices ? tx.invoice.count({ where: { customerId } }) : 0,
        canInvoices
          ? tx.invoice.groupBy({
              by: ['currency'],
              where: { customerId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
              _sum: { balanceDue: true },
            })
          : null,
        canInvoices
          ? tx.payment.findMany({
              where: { invoice: { customerId } },
              select: {
                id: true,
                amount: true,
                currency: true,
                method: true,
                paidAt: true,
                reversesId: true,
                invoice: { select: { id: true, invoiceNumber: true } },
              },
              orderBy: { paidAt: 'desc' },
              take: RECENT,
            })
          : null,
        jobWhere
          ? tx.approval.findMany({
              where: {
                approverType: 'CUSTOMER',
                status: { in: ['REJECTED', 'CLARIFICATION_REQUESTED'] },
                job: jobWhere,
              },
              select: {
                id: true,
                status: true,
                comment: true,
                decidedAt: true,
                job: { select: { id: true, jobNumber: true, title: true } },
              },
              orderBy: { decidedAt: 'desc' },
              take: RECENT,
            })
          : null,
      ]);

    return {
      jobs: jobs && {
        count: jobCount,
        recent: jobs.map((j) => ({
          id: j.id,
          number: `J-${j.jobNumber}`,
          title: j.title,
          status: j.status,
          scheduledStart: j.scheduledStart?.toISOString() ?? null,
        })),
      },
      quotes: quotes && {
        count: quoteCount,
        recent: quotes.map((q) => ({
          id: q.id,
          number: formatQuoteNumber(q.quoteNumber),
          status: q.status,
          total: money(q.total, q.currency),
          currency: q.currency,
        })),
      },
      invoices: invoices && {
        count: invoiceCount,
        /** Still owed on issued invoices, per currency. */
        outstanding: (owed ?? []).map((o) => ({
          currency: o.currency,
          amount: money(o._sum.balanceDue ?? new Prisma.Decimal(0), o.currency),
        })),
        recent: invoices.map((i) => ({
          id: i.id,
          number: formatInvoiceNumber(i.invoiceNumber),
          status: i.status,
          total: money(i.total, i.currency),
          balanceDue: money(i.balanceDue, i.currency),
          currency: i.currency,
        })),
      },
      payments: payments && {
        recent: payments.map((p) => ({
          id: p.id,
          amount: money(p.amount, p.currency),
          currency: p.currency,
          method: p.method,
          paidAt: p.paidAt.toISOString(),
          reversal: p.reversesId !== null,
          invoice: { id: p.invoice.id, number: formatInvoiceNumber(p.invoice.invoiceNumber) },
        })),
      },
      complaints: complaints && {
        recent: complaints.map((c) => ({
          id: c.id,
          kind: c.status === 'REJECTED' ? 'rejected' : 'question',
          comment: c.comment,
          decidedAt: c.decidedAt?.toISOString() ?? null,
          job: { id: c.job.id, number: `J-${c.job.jobNumber}`, title: c.job.title },
        })),
      },
    };
  });
}

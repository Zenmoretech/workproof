import { Prisma, prisma, withTenant, type TenantTx } from '@workproof/db';
import {
  balanceDue,
  compareMoney,
  currencyDecimals,
  roundMoney,
  sumMoney,
  type CreateInvoiceInput,
  type FinanceListQuery,
  type PaymentWebhookInput,
  type RecordPaymentInput,
  type TaxRateInput,
  type UpdateInvoiceInput,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { assertOneUpdated, assertVersion } from '../../common/concurrency';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import { activeMembersWith } from '../../common/members';
import type { AuthContext } from '../../types/express';
import { textCustomer } from '../integrations/outbound';
import { jobScope } from '../jobs/jobs.policy';
import { checkoutProvider, payUrl } from '../online-payments/online-payments.service';
import { invoicePdf, type PdfLanguage } from './invoice-pdf';
import { deliverNotifications, queueNotifications } from '../notifications/notifications.service';
import {
  activeCustomer,
  audit,
  companyCurrency,
  lineDto,
  money,
  nextNumber,
  priceLines,
  today,
  type Ctx,
} from './documents';

/**
 * F12 invoices and payments (spec §6.9, AC-09, AC-10, AC-13). Amounts are exact
 * decimals rounded to the currency's minor unit. Issued invoices never change:
 * they are voided (with a reason) and replaced. Payments are never edited: a
 * mistake is undone with a reversal that points at the original.
 */

const include = {
  lines: { orderBy: { sortOrder: 'asc' } },
  payments: { orderBy: { paidAt: 'asc' } },
  customer: { select: { id: true, name: true, email: true, billingAddress: true } },
  job: { select: { id: true, jobNumber: true, title: true } },
} satisfies Prisma.InvoiceInclude;
type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof include }>;

export const formatInvoiceNumber = (n: number | null) => (n ? `INV-${n}` : null);

/** Issued and unpaid past the due date shows as overdue (spec §6.9 invoice states). */
export function displayStatus(i: { status: string; dueAt: Date | null }) {
  return (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') && i.dueAt && i.dueAt < today()
    ? 'OVERDUE'
    : i.status;
}

async function names(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

function toDto(i: InvoiceRow, who: Map<string, string>) {
  const c = i.currency;
  return {
    id: i.id,
    number: formatInvoiceNumber(i.invoiceNumber),
    version: i.version,
    status: displayStatus(i),
    customer: {
      id: i.customer.id,
      name: i.customer.name,
      billingAddress: i.customer.billingAddress,
    },
    job: i.job ? { id: i.job.id, number: `J-${i.job.jobNumber}`, title: i.job.title } : null,
    quoteId: i.quoteId,
    currency: c,
    subtotal: money(i.subtotal, c),
    discountTotal: money(i.discountTotal, c),
    taxTotal: money(i.taxTotal, c),
    total: money(i.total, c),
    amountPaid: money(i.amountPaid, c),
    balanceDue: money(i.balanceDue, c),
    issuedAt: i.issuedAt?.toISOString() ?? null,
    dueAt: i.dueAt?.toISOString().slice(0, 10) ?? null,
    voidedAt: i.voidedAt?.toISOString() ?? null,
    voidReason: i.voidReason,
    terms: i.terms,
    notes: i.notes,
    createdAt: i.createdAt.toISOString(),
    lines: i.lines.map((l) => lineDto(l, c)),
    payments: i.payments.map((p) => ({
      id: p.id,
      amount: money(p.amount, c),
      method: p.method,
      reference: p.reference,
      paidAt: p.paidAt.toISOString(),
      source: p.source,
      recordedBy: p.recordedBy ? { id: p.recordedBy, name: who.get(p.recordedBy) ?? null } : null,
      reversesId: p.reversesId,
      reversed: i.payments.some((x) => x.reversesId === p.id),
      note: p.note,
    })),
  };
}

/** Branch-limited finance users see only invoices for jobs in their branches (AC-14). */
export function invoiceScope(auth: AuthContext): Prisma.InvoiceWhereInput {
  if (auth.branchIds === null) return { tenantId: auth.tenantId };
  return { tenantId: auth.tenantId, job: { branchId: { in: [...auth.branchIds] } } };
}

async function load(tx: TenantTx, auth: AuthContext | null, id: string) {
  const i = await tx.invoice.findFirst({
    where: { AND: [{ id }, ...(auth ? [invoiceScope(auth)] : [])] },
    include,
  });
  if (!i) throw AppError.notFound('Invoice');
  return i;
}

async function dto(tx: TenantTx, auth: AuthContext | null, id: string) {
  const i = await load(tx, auth, id);
  return { i, who: i.payments.map((p) => p.recordedBy) };
}

async function finish(p: Promise<{ i: InvoiceRow; who: (string | null)[] }>) {
  const { i, who } = await p;
  return toDto(i, await names(who));
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

export async function list(auth: AuthContext, q: FinanceListQuery) {
  const page = await withTenant(auth.tenantId, async (tx) => {
    const statuses = q.status?.split(',').filter(Boolean) ?? [];
    const overdue = statuses.includes('OVERDUE');
    const plain = statuses.filter((s) => s !== 'OVERDUE');
    const rows = await tx.invoice.findMany({
      where: {
        AND: [
          invoiceScope(auth),
          ...(plain.length || overdue
            ? [
                {
                  OR: [
                    ...(plain.length ? [{ status: { in: plain as never } }] : []),
                    ...(overdue
                      ? [
                          {
                            status: { in: ['ISSUED', 'PARTIALLY_PAID'] as never },
                            dueAt: { lt: today() },
                          },
                        ]
                      : []),
                  ],
                },
              ]
            : []),
          ...(q.customerId ? [{ customerId: q.customerId }] : []),
          ...(q.q ? [{ customer: { name: { contains: q.q, mode: 'insensitive' as const } } }] : []),
        ],
      },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: decodeCursor(q.cursor)! }, skip: 1 } : {}),
    });
    return toCursorPage(rows, q.limit);
  });
  const who = await names(page.items.flatMap((i) => i.payments.map((p) => p.recordedBy)));
  return { ...page, items: page.items.map((i) => toDto(i, who)) };
}

/** GET /invoices/:id. With a card provider connected, an open invoice carries its pay link. */
export async function get(auth: AuthContext, id: string) {
  const d = await finish(withTenant(auth.tenantId, (tx) => dto(tx, auth, id)));
  const open =
    ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(d.status) && Number(d.balanceDue) > 0;
  const online = open && !!(await checkoutProvider(auth.tenantId));
  return { ...d, payUrl: online ? payUrl(auth.tenantId, id) : null };
}

/**
 * The invoice as a PDF file (spec §5 "downloadable document"). For staff
 * (GET /invoices/:id/pdf, same scope as viewing it), for a signed-in customer
 * (GET /portal/invoices/:id/pdf, only their own) and for a pay link holder
 * (GET /pay/:token/pdf). Drafts have no document yet.
 */
export async function pdf(
  who: { auth: AuthContext } | { tenantId: string; customerId?: string },
  id: string,
  lang: PdfLanguage,
) {
  const tenantId = 'auth' in who ? who.auth.tenantId : who.tenantId;
  const d = await finish(
    withTenant(tenantId, (tx) => dto(tx, 'auth' in who ? who.auth : null, id)),
  );
  if ('customerId' in who && who.customerId && d.customer.id !== who.customerId)
    throw AppError.notFound('Invoice');
  if (d.status === 'DRAFT') {
    if ('auth' in who) throw new AppError('CONFLICT', 'Issue the invoice before downloading it.');
    throw AppError.notFound('Invoice');
  }
  const company = await withTenant(tenantId, (tx) =>
    tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { name: true, countryCode: true, timezone: true },
    }),
  );
  return invoicePdf(d, company, lang);
}

export function create(ctx: Ctx, input: CreateInvoiceInput) {
  const { auth } = ctx;
  return finish(
    withTenant(auth.tenantId, async (tx) => {
      await activeCustomer(tx, input.customerId);
      if (input.jobId) {
        const job = await tx.job.findFirst({
          where: { AND: [{ id: input.jobId }, jobScope(auth)] },
        });
        if (!job) throw AppError.notFound('Job');
        if (job.customerId !== input.customerId) {
          throw new AppError('VALIDATION_ERROR', 'The job belongs to a different customer.', [
            { field: 'jobId', issue: 'customer_mismatch' },
          ]);
        }
      }
      const currency = input.currency ?? (await companyCurrency(tx, auth.tenantId));
      const { rows, totals } = priceLines(input.lines, currency);
      const i = await tx.invoice.create({
        data: {
          tenantId: auth.tenantId,
          customerId: input.customerId,
          jobId: input.jobId ?? null,
          currency,
          ...totals,
          balanceDue: totals.total,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          terms: input.terms ?? null,
          notes: input.notes ?? null,
          createdBy: auth.userId,
          lines: { create: rows.map((r) => ({ tenantId: auth.tenantId, ...r })) },
        },
      });
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: i.id,
        action: 'invoice.created',
        after: { total: totals.total, currency },
      });
      return dto(tx, auth, i.id);
    }),
  );
}

export function update(ctx: Ctx, id: string, input: UpdateInvoiceInput) {
  const { auth } = ctx;
  return finish(
    withTenant(auth.tenantId, async (tx) => {
      const i = await load(tx, auth, id);
      assertVersion(input.version, i.version);
      if (i.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_TRANSITION',
          'An issued invoice cannot be changed. Void it and issue a new one.',
        );
      }
      // Claim this version first (spec §12): a parallel edit then matches nothing.
      const claimed = await tx.invoice.updateMany({
        where: { id, version: i.version },
        data: { version: { increment: 1 } },
      });
      assertOneUpdated(claimed.count);
      const currency = input.currency ?? i.currency;
      const data: Prisma.InvoiceUpdateInput = {
        currency,
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      };
      if (input.lines) {
        const { rows, totals } = priceLines(input.lines, currency);
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        Object.assign(data, totals, {
          balanceDue: totals.total,
          lines: { create: rows.map((r) => ({ tenantId: auth.tenantId, ...r })) },
        });
      }
      await tx.invoice.update({ where: { id }, data });
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: id,
        action: 'invoice.updated',
        after: { fields: Object.keys(input).filter((k) => k !== 'version') },
      });
      return dto(tx, auth, id);
    }),
  );
}

/** POST /invoices/:id/issue: numbers it, fixes it, and emails the customer (spec §17). */
export async function issue(ctx: Ctx, id: string, dueAt?: string | null) {
  const { auth } = ctx;
  let mail: { to: string; subject: string; text: string } | null = null;
  const texts: { customerId: string; text: string }[] = [];
  // With a card provider connected, the customer can pay from the email or text.
  const pay = (await checkoutProvider(auth.tenantId)) ? payUrl(auth.tenantId, id) : null;
  const result = await finish(
    withTenant(auth.tenantId, async (tx) => {
      const i = await load(tx, auth, id);
      if (i.status !== 'DRAFT')
        throw new AppError('INVALID_TRANSITION', 'This invoice has already been issued.');
      if (i.lines.length === 0)
        throw new AppError('VALIDATION_ERROR', 'Add at least one line first.');
      const n = await nextNumber(tx, auth.tenantId, 'invoice_sequence');
      const due = dueAt ? new Date(dueAt) : (i.dueAt ?? new Date(Date.now() + 14 * 86_400_000));
      const { count } = await tx.invoice.updateMany({
        where: { id, status: 'DRAFT' },
        data: { status: 'ISSUED', invoiceNumber: n, issuedAt: new Date(), dueAt: due },
      });
      if (count !== 1)
        throw new AppError('CONFLICT', 'This invoice was just changed. Refresh and try again.');
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: id,
        action: 'invoice.issued',
        before: { status: 'DRAFT' },
        after: {
          status: 'ISSUED',
          number: formatInvoiceNumber(n),
          total: money(i.total, i.currency),
        },
      });
      const company = (
        await tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId }, select: { name: true } })
      ).name;
      if (i.customer.email) {
        mail = {
          to: i.customer.email,
          subject: `Invoice ${formatInvoiceNumber(n)} from ${company}`,
          text:
            `${company} has issued invoice ${formatInvoiceNumber(n)}.\n\n` +
            `Total: ${money(i.total, i.currency)} ${i.currency}\nDue: ${due.toISOString().slice(0, 10)}\n` +
            (pay ? `\nPay online: ${pay}\n` : ''),
        };
      }
      texts.push({
        customerId: i.customerId,
        text:
          `${company}: invoice ${formatInvoiceNumber(n)} for ${money(i.total, i.currency)} ${i.currency} ` +
          `is due on ${due.toISOString().slice(0, 10)}.` +
          (pay ? ` Pay online: ${pay}` : ''),
      });
      return dto(tx, auth, id);
    }),
  );
  if (mail) await mailer.send(mail).catch(() => undefined);
  for (const t of texts) await textCustomer(auth.tenantId, t.customerId, t.text);
  return result;
}

export function voidInvoice(ctx: Ctx, id: string, reason: string) {
  const { auth } = ctx;
  return finish(
    withTenant(auth.tenantId, async (tx) => {
      const i = await load(tx, auth, id);
      if (i.status === 'VOID')
        throw new AppError('INVALID_TRANSITION', 'This invoice is already void.');
      if (compareMoney(i.amountPaid, 0) !== 0) {
        throw new AppError(
          'CONFLICT',
          'This invoice has payments. Reverse them first, then void it.',
        );
      }
      await tx.invoice.update({
        where: { id },
        data: { status: 'VOID', voidedAt: new Date(), voidReason: reason },
      });
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: id,
        action: 'invoice.voided',
        before: { status: i.status },
        after: { status: 'VOID' },
        reason,
      });
      return dto(tx, auth, id);
    }),
  );
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/**
 * Adds a payment (or a reversal) and recalculates the balance. The update only
 * applies if nobody else changed the invoice in between, so two payments recorded
 * at the same moment can never both be counted against the old balance.
 */
async function applyPayment(
  tx: TenantTx,
  invoice: InvoiceRow,
  p: {
    amount: string;
    method: Prisma.PaymentCreateInput['method'];
    reference?: string | null;
    paidAt: Date;
    recordedBy: string | null;
    source: 'MANUAL' | 'WEBHOOK';
    providerEventId?: string;
    reversesId?: string;
    note?: string | null;
  },
) {
  const decimals = currencyDecimals(invoice.currency);
  const amount = roundMoney(p.amount, decimals);
  const paid = sumMoney([invoice.amountPaid.toString(), amount], decimals);
  const balance = balanceDue(invoice.total.toString(), paid, decimals);
  if (compareMoney(balance, 0) < 0) {
    throw new AppError('VALIDATION_ERROR', 'This is more than the balance due.', [
      {
        field: 'amount',
        issue: 'more_than_balance',
        meta: { balanceDue: money(invoice.balanceDue, invoice.currency) },
      },
    ]);
  }
  const status =
    compareMoney(balance, 0) === 0
      ? 'PAID'
      : compareMoney(paid, 0) === 0
        ? 'ISSUED'
        : 'PARTIALLY_PAID';
  const { count } = await tx.invoice.updateMany({
    where: { id: invoice.id, amountPaid: invoice.amountPaid, status: invoice.status },
    data: { amountPaid: paid, balanceDue: balance, status },
  });
  if (count !== 1)
    throw new AppError('CONFLICT', 'This invoice was just changed. Refresh and try again.');
  return tx.payment.create({
    data: {
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      amount,
      currency: invoice.currency,
      method: p.method,
      reference: p.reference ?? null,
      paidAt: p.paidAt,
      recordedBy: p.recordedBy,
      source: p.source,
      providerEventId: p.providerEventId ?? null,
      reversesId: p.reversesId ?? null,
      note: p.note ?? null,
    },
  });
}

async function paymentNotices(
  tx: TenantTx,
  invoice: InvoiceRow,
  amount: string,
  excludeUserId: string | null,
) {
  return queueNotifications(tx, {
    tenantId: invoice.tenantId,
    eventType: 'payment.recorded',
    userIds: await activeMembersWith(
      invoice.tenantId,
      ['payment.record', 'invoice.issue'],
      null,
      tx,
    ),
    payload: {
      title: `${formatInvoiceNumber(invoice.invoiceNumber)} · ${invoice.customer.name}`,
      reason: `${amount} ${invoice.currency}`,
    },
    dedupeKey: `payment.recorded:${invoice.id}:${Date.now()}`,
    excludeUserId,
  });
}

function receiptMail(invoice: InvoiceRow, amount: string, company: string) {
  if (!invoice.customer.email) return null;
  return {
    to: invoice.customer.email,
    subject: `Payment received for ${formatInvoiceNumber(invoice.invoiceNumber)}`,
    text: `Thank you. ${company} received ${amount} ${invoice.currency} for invoice ${formatInvoiceNumber(invoice.invoiceNumber)}.`,
  };
}

/** POST /invoices/:id/payments (payment.record, AC-10). */
export async function recordPayment(ctx: Ctx, id: string, input: RecordPaymentInput) {
  const { auth } = ctx;
  let ids: string[] = [];
  let mail: ReturnType<typeof receiptMail> = null;
  const result = await finish(
    withTenant(auth.tenantId, async (tx) => {
      const i = await load(tx, auth, id);
      if (i.status !== 'ISSUED' && i.status !== 'PARTIALLY_PAID') {
        throw new AppError(
          'INVALID_TRANSITION',
          'Payments can only be recorded on an issued, unpaid invoice.',
        );
      }
      const p = await applyPayment(tx, i, {
        amount: input.amount,
        method: input.method,
        reference: input.reference,
        paidAt: new Date(input.paidAt),
        recordedBy: auth.userId,
        source: 'MANUAL',
        note: input.note,
      });
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: id,
        action: 'payment.recorded',
        metadata: { paymentId: p.id, amount: money(p.amount, i.currency), method: input.method },
      });
      ids = await paymentNotices(tx, i, money(p.amount, i.currency), auth.userId);
      const company = (
        await tx.tenant.findUniqueOrThrow({ where: { id: auth.tenantId }, select: { name: true } })
      ).name;
      mail = receiptMail(i, money(p.amount, i.currency), company);
      return dto(tx, auth, id);
    }),
  );
  await deliverNotifications(auth.tenantId, ids);
  if (mail) await mailer.send(mail).catch(() => undefined);
  return result;
}

/** POST /invoices/:id/payments/:paymentId/reverse: undo a mistaken payment, with a reason. */
export function reversePayment(ctx: Ctx, id: string, paymentId: string, reason: string) {
  const { auth } = ctx;
  return finish(
    withTenant(auth.tenantId, async (tx) => {
      const i = await load(tx, auth, id);
      const p = i.payments.find((x) => x.id === paymentId);
      if (!p || p.reversesId) throw AppError.notFound('Payment');
      if (i.payments.some((x) => x.reversesId === p.id)) {
        throw new AppError('CONFLICT', 'This payment has already been reversed.');
      }
      const r = await applyPayment(tx, i, {
        amount: new Prisma.Decimal(p.amount).negated().toString(),
        method: p.method,
        reference: p.reference,
        paidAt: new Date(),
        recordedBy: auth.userId,
        source: 'MANUAL',
        reversesId: p.id,
        note: reason,
      });
      await audit(tx, ctx, {
        entityType: 'invoice',
        entityId: id,
        action: 'payment.reversed',
        reason,
        metadata: { paymentId: p.id, reversalId: r.id, amount: money(p.amount, i.currency) },
      });
      return dto(tx, auth, id);
    }),
  );
}

/**
 * A payment provider's signed event (spec §15, AC-13). Called after the signature
 * and timestamp have been checked. The event id is stored with the payment under a
 * unique constraint, so a repeated delivery is recognised and changes nothing.
 */
export async function recordWebhookPayment(tenantId: string, e: PaymentWebhookInput) {
  return withTenant(tenantId, async (tx) => {
    const seen = await tx.payment.findFirst({ where: { tenantId, providerEventId: e.eventId } });
    if (seen) return { duplicate: true, paymentId: seen.id };
    const i = await load(tx, null, e.invoiceId);
    if (i.currency !== e.currency) {
      throw new AppError('VALIDATION_ERROR', 'The payment currency does not match the invoice.');
    }
    if (i.status !== 'ISSUED' && i.status !== 'PARTIALLY_PAID') {
      throw new AppError('INVALID_TRANSITION', 'The invoice is not open for payment.');
    }
    try {
      const p = await applyPayment(tx, i, {
        amount: e.amount,
        method: 'ONLINE',
        reference: e.reference ?? e.eventId,
        paidAt: new Date(e.paidAt),
        recordedBy: null,
        source: 'WEBHOOK',
        providerEventId: e.eventId,
      });
      await tx.activityEvent.create({
        data: {
          tenantId,
          actorId: null,
          source: 'integration',
          entityType: 'invoice',
          entityId: i.id,
          action: 'payment.recorded',
          metadata: {
            paymentId: p.id,
            amount: money(p.amount, i.currency),
            method: 'ONLINE',
            eventId: e.eventId,
          },
        },
      });
      return { duplicate: false, paymentId: p.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return { duplicate: true, paymentId: null };
      }
      throw err;
    }
  });
}

// ---------------------------------------------------------------------------
// Tax rates (country-specific, versioned by validity dates)
// ---------------------------------------------------------------------------

export function listTaxRates(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.taxRate.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: [{ countryCode: 'asc' }, { name: 'asc' }, { validFrom: 'desc' }],
    });
    const now = today();
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      countryCode: r.countryCode,
      ratePercent: r.ratePercent.toString(),
      validFrom: r.validFrom.toISOString().slice(0, 10),
      validTo: r.validTo?.toISOString().slice(0, 10) ?? null,
      current: r.validFrom <= now && (!r.validTo || r.validTo >= now),
    }));
  });
}

/** Adding a new rate for the same name closes the previous version the day before. */
export async function addTaxRate(ctx: Ctx, input: TaxRateInput) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    const from = new Date(input.validFrom);
    const previous = await tx.taxRate.findFirst({
      where: {
        tenantId: auth.tenantId,
        name: input.name,
        countryCode: input.countryCode,
        validTo: null,
        validFrom: { lt: from },
      },
    });
    if (previous) {
      await tx.taxRate.update({
        where: { id: previous.id },
        data: { validTo: new Date(from.getTime() - 86_400_000) },
      });
    }
    await tx.taxRate.create({
      data: {
        tenantId: auth.tenantId,
        name: input.name,
        countryCode: input.countryCode,
        ratePercent: input.ratePercent,
        validFrom: from,
        validTo: input.validTo ? new Date(input.validTo) : null,
      },
    });
  });
  return listTaxRates(auth);
}

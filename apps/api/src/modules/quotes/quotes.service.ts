import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  formatJobNumber,
  type CreateQuoteInput,
  type FinanceListQuery,
  type UpdateQuoteInput,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { assertOneUpdated, assertVersion } from '../../common/concurrency';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import type { AuthContext } from '../../types/express';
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
} from '../invoices/documents';
import { textCustomer } from '../integrations/outbound';
import * as jobsRepo from '../jobs/jobs.repository';

/** F12 quotes (spec §6.9): draft -> sent -> accepted/rejected/expired -> converted. */

const include = {
  lines: { orderBy: { sortOrder: 'asc' } },
  customer: { select: { id: true, name: true, email: true } },
} satisfies Prisma.QuoteInclude;
type QuoteRow = Prisma.QuoteGetPayload<{ include: typeof include }>;

export const formatQuoteNumber = (n: number) => `Q-${n}`;

/** Sent quotes past their date show as expired, and can no longer be accepted. */
function statusOf(q: { status: string; validUntil: Date | null }) {
  return q.status === 'SENT' && q.validUntil && q.validUntil < today() ? 'EXPIRED' : q.status;
}

function toDto(q: QuoteRow) {
  const c = q.currency;
  return {
    id: q.id,
    number: formatQuoteNumber(q.quoteNumber),
    version: q.version,
    status: statusOf(q),
    customer: { id: q.customer.id, name: q.customer.name },
    currency: c,
    subtotal: money(q.subtotal, c),
    discountTotal: money(q.discountTotal, c),
    taxTotal: money(q.taxTotal, c),
    total: money(q.total, c),
    validUntil: q.validUntil?.toISOString().slice(0, 10) ?? null,
    terms: q.terms,
    notes: q.notes,
    sentAt: q.sentAt?.toISOString() ?? null,
    decidedAt: q.decidedAt?.toISOString() ?? null,
    decisionNote: q.decisionNote,
    jobId: q.jobId,
    invoiceId: q.invoiceId,
    createdAt: q.createdAt.toISOString(),
    lines: q.lines.map((l) => lineDto(l, c)),
  };
}

async function load(tx: TenantTx, id: string) {
  const q = await tx.quote.findUnique({ where: { id }, include });
  if (!q) throw AppError.notFound('Quote');
  return q;
}

export function list(auth: AuthContext, q: FinanceListQuery) {
  return withTenant(auth.tenantId, async (tx) => {
    const statuses = q.status?.split(',').filter(Boolean);
    const rows = await tx.quote.findMany({
      where: {
        tenantId: auth.tenantId,
        ...(statuses?.length ? { status: { in: statuses as never } } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.q ? { customer: { name: { contains: q.q, mode: 'insensitive' } } } : {}),
      },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: decodeCursor(q.cursor)! }, skip: 1 } : {}),
    });
    const page = toCursorPage(rows, q.limit);
    return { ...page, items: page.items.map(toDto) };
  });
}

export function get(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => toDto(await load(tx, id)));
}

export function create(ctx: Ctx, input: CreateQuoteInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    await activeCustomer(tx, input.customerId);
    const currency = input.currency ?? (await companyCurrency(tx, ctx.auth.tenantId));
    const { rows, totals } = priceLines(input.lines, currency);
    const q = await tx.quote.create({
      data: {
        tenantId: ctx.auth.tenantId,
        customerId: input.customerId,
        quoteNumber: await nextNumber(tx, ctx.auth.tenantId, 'quote_sequence'),
        currency,
        ...totals,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        terms: input.terms ?? null,
        notes: input.notes ?? null,
        createdBy: ctx.auth.userId,
        lines: { create: rows.map((r) => ({ tenantId: ctx.auth.tenantId, ...r })) },
      },
      include,
    });
    await audit(tx, ctx, {
      entityType: 'quote',
      entityId: q.id,
      action: 'quote.created',
      after: { number: q.quoteNumber, total: totals.total, currency },
    });
    return toDto(q);
  });
}

export function update(ctx: Ctx, id: string, input: UpdateQuoteInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const q = await load(tx, id);
    assertVersion(input.version, q.version);
    if (q.status !== 'DRAFT') {
      throw new AppError(
        'INVALID_TRANSITION',
        'Only a draft quote can be changed. Copy it into a new quote instead.',
      );
    }
    // Claim this version first (spec §12): a parallel edit then matches nothing.
    const claimed = await tx.quote.updateMany({
      where: { id, version: q.version },
      data: { version: { increment: 1 } },
    });
    assertOneUpdated(claimed.count);
    const currency = input.currency ?? q.currency;
    const data: Prisma.QuoteUpdateInput = {
      currency,
      ...(input.validUntil !== undefined
        ? { validUntil: input.validUntil ? new Date(input.validUntil) : null }
        : {}),
      ...(input.terms !== undefined ? { terms: input.terms } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    };
    if (input.lines) {
      const { rows, totals } = priceLines(input.lines, currency);
      await tx.quoteLine.deleteMany({ where: { quoteId: id } });
      Object.assign(data, totals, {
        lines: { create: rows.map((r) => ({ tenantId: ctx.auth.tenantId, ...r })) },
      });
    }
    await tx.quote.update({ where: { id }, data });
    await audit(tx, ctx, {
      entityType: 'quote',
      entityId: id,
      action: 'quote.updated',
      after: { fields: Object.keys(input).filter((k) => k !== 'version') },
    });
    return toDto(await load(tx, id));
  });
}

/** Moves a quote from one of `from` to `to`; the state guard makes double clicks harmless. */
async function move(
  tx: TenantTx,
  ctx: Ctx,
  q: QuoteRow,
  from: string[],
  to: Prisma.QuoteUpdateInput & { status: 'SENT' | 'ACCEPTED' | 'REJECTED' | 'CONVERTED' },
  action: string,
  note?: string | null,
) {
  if (!from.includes(statusOf(q))) {
    throw new AppError(
      'INVALID_TRANSITION',
      `A quote that is ${statusOf(q).toLowerCase()} cannot be ${to.status.toLowerCase()}.`,
    );
  }
  const { count } = await tx.quote.updateMany({
    where: { id: q.id, status: q.status },
    data: to as Prisma.QuoteUpdateManyMutationInput,
  });
  if (count !== 1)
    throw new AppError('CONFLICT', 'This quote was just changed. Refresh and try again.');
  await audit(tx, ctx, {
    entityType: 'quote',
    entityId: q.id,
    action,
    before: { status: q.status },
    after: { status: to.status },
    reason: note ?? null,
  });
}

/** POST /quotes/:id/send: marks it sent and emails the customer a summary. */
export async function send(ctx: Ctx, id: string) {
  const { mail, dto, text } = await withTenant(ctx.auth.tenantId, async (tx) => {
    const q = await load(tx, id);
    if (q.lines.length === 0)
      throw new AppError('VALIDATION_ERROR', 'Add at least one line first.');
    await move(tx, ctx, q, ['DRAFT', 'SENT'], { status: 'SENT', sentAt: new Date() }, 'quote.sent');
    const company = (
      await tx.tenant.findUniqueOrThrow({
        where: { id: ctx.auth.tenantId },
        select: { name: true },
      })
    ).name;
    const fresh = await load(tx, id);
    return {
      dto: toDto(fresh),
      text:
        `${company}: quote ${formatQuoteNumber(fresh.quoteNumber)} for ${money(fresh.total, fresh.currency)} ${fresh.currency}` +
        (fresh.validUntil ? `, valid until ${fresh.validUntil.toISOString().slice(0, 10)}` : '') +
        '. Contact us to accept it or ask questions.',
      mail: fresh.customer.email
        ? {
            to: fresh.customer.email,
            subject: `Quote ${formatQuoteNumber(fresh.quoteNumber)} from ${company}`,
            text:
              `${company} has sent you quote ${formatQuoteNumber(fresh.quoteNumber)}.\n\n` +
              fresh.lines
                .map((l) => `- ${l.description}: ${money(l.lineTotal, fresh.currency)}`)
                .join('\n') +
              `\n\nTotal: ${money(fresh.total, fresh.currency)} ${fresh.currency}` +
              (fresh.validUntil
                ? `\nValid until: ${fresh.validUntil.toISOString().slice(0, 10)}`
                : '') +
              `\n\nReply to this email to accept or ask questions.`,
          }
        : null,
    };
  });
  if (mail) await mailer.send(mail).catch(() => undefined);
  await textCustomer(ctx.auth.tenantId, dto.customer.id, text);
  return dto;
}

/** POST /quotes/:id/accept: records the customer's acceptance (taken by phone, email or in person). */
export function accept(ctx: Ctx, id: string, note?: string | null) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const q = await load(tx, id);
    await move(
      tx,
      ctx,
      q,
      ['SENT'],
      { status: 'ACCEPTED', decidedAt: new Date(), decisionNote: note ?? null },
      'quote.accepted',
      note,
    );
    return toDto(await load(tx, id));
  });
}

export function reject(ctx: Ctx, id: string, note?: string | null) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const q = await load(tx, id);
    await move(
      tx,
      ctx,
      q,
      ['SENT', 'EXPIRED'],
      { status: 'REJECTED', decidedAt: new Date(), decisionNote: note ?? null },
      'quote.rejected',
      note,
    );
    return toDto(await load(tx, id));
  });
}

/**
 * Accepted quote -> job or invoice, using the quote's own customer and lines,
 * so nothing is typed twice (spec §6.9).
 */
export async function convert(ctx: Ctx, id: string, to: 'job' | 'invoice') {
  const { auth } = ctx;
  if (to === 'job' && !auth.permissions.has('job.create')) throw AppError.forbidden();
  if (to === 'invoice' && !auth.permissions.has('invoice.issue')) throw AppError.forbidden();
  return withTenant(auth.tenantId, async (tx) => {
    const q = await load(tx, id);
    if (
      q.status === 'CONVERTED' &&
      ((to === 'job' && q.jobId) || (to === 'invoice' && q.invoiceId))
    ) {
      throw new AppError(
        'CONFLICT',
        `This quote has already been turned into ${to === 'job' ? 'a job' : 'an invoice'}.`,
      );
    }
    if (q.status !== 'ACCEPTED' && q.status !== 'CONVERTED') {
      throw new AppError('INVALID_TRANSITION', 'Only an accepted quote can be converted.');
    }
    let jobId = q.jobId;
    let invoiceId = q.invoiceId;
    if (to === 'job') {
      const job = await tx.job.create({
        data: {
          tenantId: auth.tenantId,
          jobNumber: await jobsRepo.nextJobNumber(tx, auth.tenantId),
          customerId: q.customerId,
          title: `Work from quote ${formatQuoteNumber(q.quoteNumber)}`,
          description: q.lines.map((l) => `${l.quantity.toString()} × ${l.description}`).join('\n'),
          createdBy: auth.userId,
        },
      });
      jobId = job.id;
      await audit(tx, ctx, {
        entityType: 'quote',
        entityId: q.id,
        action: 'quote.converted',
        metadata: { to, jobId, jobNumber: formatJobNumber(job.jobNumber) },
      });
    } else {
      const invoice = await tx.invoice.create({
        data: {
          tenantId: auth.tenantId,
          customerId: q.customerId,
          quoteId: q.id,
          jobId: q.jobId,
          currency: q.currency,
          subtotal: q.subtotal,
          discountTotal: q.discountTotal,
          taxTotal: q.taxTotal,
          total: q.total,
          balanceDue: q.total,
          terms: q.terms,
          createdBy: auth.userId,
          lines: {
            create: q.lines.map((l) => ({
              tenantId: auth.tenantId,
              description: l.description,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              discountPercent: l.discountPercent,
              taxRate: l.taxRate,
              lineSubtotal: l.lineSubtotal,
              lineDiscount: l.lineDiscount,
              lineTax: l.lineTax,
              lineTotal: l.lineTotal,
              sortOrder: l.sortOrder,
            })),
          },
        },
      });
      invoiceId = invoice.id;
      await audit(tx, ctx, {
        entityType: 'quote',
        entityId: q.id,
        action: 'quote.converted',
        metadata: { to, invoiceId },
      });
    }
    await tx.quote.update({ where: { id }, data: { status: 'CONVERTED', jobId, invoiceId } });
    return toDto(await load(tx, id));
  });
}

export { prisma as _prisma };

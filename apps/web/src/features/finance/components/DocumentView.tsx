import { FileText } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { Invoice, Quote } from '../types';

// Same look as job statuses: soft fill, matching ring, readable text.
const NEUTRAL = 'bg-muted text-muted-foreground ring-border';
const INFO = 'bg-accent text-accent-foreground ring-primary/15';
const GOOD = 'bg-success/10 text-success ring-success/25';
const WAIT = 'bg-warning/10 text-[hsl(28_90%_26%)] ring-warning/30';
const BAD = 'bg-destructive/10 text-destructive ring-destructive/25';
const TONE: Record<string, string> = {
  DRAFT: NEUTRAL,
  SENT: INFO,
  ISSUED: INFO,
  ACCEPTED: GOOD,
  PAID: GOOD,
  CONVERTED: GOOD,
  PARTIALLY_PAID: WAIT,
  OVERDUE: BAD,
  REJECTED: BAD,
  EXPIRED: NEUTRAL,
  VOID: `${NEUTRAL} line-through`,
  SUBMITTED: INFO,
  APPROVED: GOOD,
};

/** Money with thousands separators for lists; the amount itself is unchanged. */
function grouped(amount: string) {
  const [whole, cents] = amount.split('.');
  const n = Number(whole).toLocaleString('en-US');
  return cents !== undefined ? `${n}.${cents}` : n;
}

/** A status pill with its words: colour is never the only signal. */
export function FinanceStatus({ status }: { status: string }) {
  const t = useTranslations('finance.status');
  return (
    <span
      data-testid="finance-status"
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset',
        TONE[status] ?? NEUTRAL,
      )}
    >
      {t(status)}
    </span>
  );
}

/** Lines, tax and totals of a quote or invoice (spec §5 invoice detail). */
export function DocumentView({ doc }: { doc: Quote | Invoice }) {
  const t = useTranslations('finance.lines');
  const invoice = 'balanceDue' in doc ? doc : null;
  return (
    <div className="space-y-3">
      {/* Focusable so keyboard users can scroll a wide table on a phone. */}
      <div className="overflow-x-auto" role="region" aria-label={t('title')} tabIndex={0}>
        <table className="w-full text-sm">
          <caption className="sr-only">{t('title')}</caption>
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="py-2 pr-2">
                {t('item')}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t('quantity')}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t('unitPrice')}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t('discount')}
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                {t('tax')}
              </th>
              <th scope="col" className="py-2 pl-2 text-right">
                {t('amount')}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {doc.lines.map((l) => (
              <tr key={l.id} className="border-b">
                <td className="py-2 pr-2">{l.description}</td>
                <td className="px-2 py-2 text-right">{l.quantity}</td>
                <td className="px-2 py-2 text-right">{l.unitPrice}</td>
                <td className="px-2 py-2 text-right">
                  {Number(l.discountPercent) ? `${l.discountPercent}%` : '—'}
                </td>
                <td className="px-2 py-2 text-right">
                  {Number(l.taxRate) ? `${l.taxRate}%` : '—'}
                </td>
                <td className="py-2 pl-2 text-right">{l.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto grid max-w-xs grid-cols-2 gap-1 text-sm tabular-nums">
        <dt>{t('subtotal')}</dt>
        <dd className="text-right">{doc.subtotal}</dd>
        <dt>{t('discountTotal')}</dt>
        <dd className="text-right">−{doc.discountTotal}</dd>
        <dt>{t('taxTotal')}</dt>
        <dd className="text-right">{doc.taxTotal}</dd>
        <dt className="font-semibold">{t('total')}</dt>
        <dd className="text-right font-semibold">
          {doc.total} {doc.currency}
        </dd>
        {invoice && (
          <>
            <dt>{t('paid')}</dt>
            <dd className="text-right">{invoice.amountPaid}</dd>
            <dt className="font-semibold">{t('balance')}</dt>
            <dd className="text-right font-semibold" data-testid="balance-due">
              {invoice.balanceDue} {doc.currency}
            </dd>
          </>
        )}
      </dl>
      {doc.terms && (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{doc.terms}</p>
      )}
    </div>
  );
}

export function DocumentList({
  docs,
  base,
}: {
  docs: (Quote | Invoice)[];
  base: '/app/quotes' | '/app/invoices';
}) {
  const t = useTranslations('finance');
  if (docs.length === 0) {
    return (
      <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
        {t('empty')}
      </p>
    );
  }
  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-card">
      {docs.map((d) => (
        <li key={d.id}>
          <Link
            href={`${base}/${d.id}`}
            className="group flex flex-wrap items-center gap-x-4 gap-y-2 p-4 transition-colors hover:bg-accent/40"
          >
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary"
            >
              <FileText className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                  {d.number ?? t('draft')}
                </span>
                <span className="truncate font-semibold group-hover:text-primary">
                  {d.customer.name}
                </span>
              </p>
              {'balanceDue' in d && d.status !== 'DRAFT' && (
                <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                  {t('balanceShort', { amount: grouped(d.balanceDue) })}
                </p>
              )}
            </div>
            <p className="text-right font-bold tabular-nums">
              {grouped(d.total)}{' '}
              <span className="text-xs font-semibold text-muted-foreground">{d.currency}</span>
            </p>
            <FinanceStatus status={d.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

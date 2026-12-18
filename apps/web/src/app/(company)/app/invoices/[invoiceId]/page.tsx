import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { DownloadPdfLink } from '@/components/shared/DownloadPdfLink';
import { RecordDetail } from '@/components/shared/RecordDetail';
import type { ActivityEvent } from '@/features/activity/types';
import { DocumentView, FinanceStatus } from '@/features/finance/components/DocumentView';
import { InvoiceActions, ReversePayment } from '@/features/finance/components/FinanceForms';
import type { Invoice } from '@/features/finance/types';
import { formatWhen } from '@/features/jobs/time';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Invoice' };

/** Invoice detail (spec F12, §5): lines, tax, total, payments, balance, downloadable document. */
export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const tm = await getTranslations('finance.method');
  const tc = await getTranslations('common');
  const locale = await getLocale();
  const { invoiceId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) notFound();
  const invoice = await serverGet<Invoice>(`/invoices/${invoiceId}`);
  if (!invoice) notFound();
  const perms = me.membership?.permissions ?? [];
  const tz = me.activeTenant.timezone;
  const events =
    perms.includes('audit.read') && me.membership?.branchId === null
      ? ((await serverGet<ActivityEvent[]>(
          `/activity?entityType=invoice&entityId=${invoiceId}&limit=15`,
        )) ?? [])
      : [];

  return (
    <RecordDetail
      kind="invoice"
      id={invoice.id}
      title={`${invoice.number ?? t('draft')} · ${invoice.customer.name}`}
      labels={{ owner: t('balance'), nextAction: t('dueAt') }}
      status={<FinanceStatus status={invoice.status} />}
      owner={`${invoice.balanceDue} ${invoice.currency}`}
      nextAction={invoice.dueAt ?? undefined}
      events={events}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-3 text-sm">
          {invoice.status !== 'DRAFT' && (
            <a
              href={`/app/invoices/${invoice.id}/print`}
              className="inline-flex h-touch items-center rounded-md border px-4 font-medium hover:bg-muted"
            >
              {t('invoice.document')}
            </a>
          )}
          {invoice.status !== 'DRAFT' && (
            <DownloadPdfLink
              href={`/api/v1/invoices/${invoice.id}/pdf?lang=${locale === 'ta' ? 'ta' : 'en'}`}
              label={tc('downloadPdf')}
            />
          )}
          {invoice.job && (
            <Link
              href={`/app/jobs/${invoice.job.id}`}
              className="inline-flex h-touch items-center font-medium text-primary underline"
            >
              {invoice.job.number} {invoice.job.title}
            </Link>
          )}
        </div>
        {invoice.payUrl && (
          <section
            className="space-y-2 rounded-xl border bg-card shadow-card p-4"
            aria-labelledby="pay-link-heading"
          >
            <h2 id="pay-link-heading" className="text-base font-semibold">
              {t('invoice.payLink')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('invoice.payLinkHint')}</p>
            <a href={invoice.payUrl} className="break-all text-sm text-primary underline">
              {invoice.payUrl}
            </a>
          </section>
        )}
        {invoice.voidReason && (
          <p className="rounded-md bg-muted p-3 text-sm">
            {t('invoice.voided', { reason: invoice.voidReason })}
          </p>
        )}
        {(perms.includes('invoice.issue') || perms.includes('payment.record')) && (
          <section
            className="space-y-3 rounded-xl border bg-card shadow-card p-4"
            aria-label={t('actions')}
          >
            <h2 className="text-base font-semibold">{t('actions')}</h2>
            <InvoiceActions
              invoice={invoice}
              canIssue={perms.includes('invoice.issue')}
              canRecordPayment={perms.includes('payment.record')}
            />
          </section>
        )}
        <section
          className="rounded-xl border bg-card shadow-card p-4"
          aria-label={t('lines.title')}
        >
          <DocumentView doc={invoice} />
        </section>
        <section
          className="space-y-2 rounded-xl border bg-card shadow-card p-4"
          aria-labelledby="payments-heading"
        >
          <h2 id="payments-heading" className="text-base font-semibold">
            {t('invoice.payments')}
          </h2>
          {invoice.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('invoice.noPayments')}</p>
          ) : (
            <ul className="divide-y text-sm">
              {invoice.payments.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-2 py-2"
                  data-testid="payment"
                >
                  <span
                    className={`font-medium tabular-nums ${p.reversesId ? 'text-destructive' : ''}`}
                  >
                    {p.amount} {invoice.currency}
                  </span>
                  <span className="text-muted-foreground">
                    {tm(p.method)} · {formatWhen(p.paidAt, locale, tz)}
                    {p.reference ? ` · ${p.reference}` : ''} ·{' '}
                    {p.source === 'WEBHOOK' ? t('invoice.byProvider') : (p.recordedBy?.name ?? '')}
                  </span>
                  {p.reversesId && (
                    <span className="text-xs">
                      {t('invoice.reversal', { reason: p.note ?? '' })}
                    </span>
                  )}
                  {p.reversed && (
                    <span className="text-xs text-muted-foreground">
                      {t('invoice.wasReversed')}
                    </span>
                  )}
                  {perms.includes('payment.record') && !p.reversesId && !p.reversed && (
                    <ReversePayment invoiceId={invoice.id} paymentId={p.id} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </RecordDetail>
  );
}

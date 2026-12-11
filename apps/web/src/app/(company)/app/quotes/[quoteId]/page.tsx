import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import { DocumentView, FinanceStatus } from '@/features/finance/components/DocumentView';
import { QuoteActions } from '@/features/finance/components/FinanceForms';
import type { Quote } from '@/features/finance/types';
import type { ActivityEvent } from '@/features/activity/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Quote' };

/** One quote (spec F12: /app/quotes/[quoteId]). */
export default async function QuotePage({ params }: { params: Promise<{ quoteId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const { quoteId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(quoteId)) notFound();
  const quote = await serverGet<Quote>(`/quotes/${quoteId}`);
  if (!quote) notFound();
  const perms = me.membership?.permissions ?? [];
  const events =
    perms.includes('audit.read') && me.membership?.branchId === null
      ? ((await serverGet<ActivityEvent[]>(
          `/activity?entityType=quote&entityId=${quoteId}&limit=15`,
        )) ?? [])
      : [];

  return (
    <RecordDetail
      kind="quote"
      id={quote.id}
      title={`${quote.number} · ${quote.customer.name}`}
      labels={{ owner: t('customer'), nextAction: t('validUntil') }}
      status={<FinanceStatus status={quote.status} />}
      owner={quote.customer.name}
      nextAction={quote.validUntil ?? undefined}
      events={events}
    >
      <div className="space-y-4">
        {perms.includes('quote.create') && (
          <section
            className="space-y-3 rounded-xl border bg-card shadow-card p-4"
            aria-label={t('actions')}
          >
            <h2 className="text-base font-semibold">{t('actions')}</h2>
            <QuoteActions
              quote={quote}
              canConvertJob={perms.includes('job.create')}
              canConvertInvoice={perms.includes('invoice.issue')}
            />
          </section>
        )}
        {(quote.jobId || quote.invoiceId) && (
          <p className="text-sm">
            {quote.jobId && (
              <Link
                href={`/app/jobs/${quote.jobId}`}
                className="mr-4 font-medium text-primary underline"
              >
                {t('quote.openJob')}
              </Link>
            )}
            {quote.invoiceId && (
              <Link
                href={`/app/invoices/${quote.invoiceId}`}
                className="font-medium text-primary underline"
              >
                {t('quote.openInvoice')}
              </Link>
            )}
          </p>
        )}
        <section
          className="rounded-xl border bg-card shadow-card p-4"
          aria-label={t('lines.title')}
        >
          <DocumentView doc={quote} />
        </section>
      </div>
    </RecordDetail>
  );
}

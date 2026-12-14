import type { Metadata } from 'next';
import { FileText } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatDay, formatWhen } from '@/features/jobs/time';
import { QuoteAnswer } from '@/features/portal/components/PortalForms';
import type { PortalJob, PortalQuote, PortalSummary } from '@/features/portal/types';
import { formatMoney } from '@/lib/format';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Documents' };

/** Quotes to answer, and the work reports of finished jobs (spec §5 customer portal). */
export default async function PortalDocumentsPage() {
  await requirePortal();
  const t = await getTranslations('portal.documents');
  const tf = await getTranslations('finance.status');
  const locale = await getLocale();
  const [quotes, jobs, summary] = await Promise.all([
    serverGet<PortalQuote[]>('/portal/quotes').then((x) => x ?? []),
    serverGet<PortalJob[]>('/portal/jobs').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  const tz = summary?.timeZone ?? 'UTC';
  const reports = jobs.filter((j) => j.status === 'COMPLETED');

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title={t('title')} description={t('description')} />

      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t('quotes')}</h2>
        {quotes.length === 0 ? (
          <EmptyState icon={FileText} title={t('noQuotes')} headingLevel={3} />
        ) : (
          <ul className="space-y-3">
            {quotes.map((q) => (
              <li key={q.id} className="space-y-3 rounded-xl border bg-card p-5 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{q.number}</p>
                    <p className="text-sm text-muted-foreground">
                      {q.validUntil
                        ? t('validUntil', { day: formatDay(q.validUntil, locale) })
                        : t('noExpiry')}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold tabular-nums">
                      {formatMoney(q.total, q.currency, locale)}
                    </p>
                    <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                      {tf.has(q.status) ? tf(q.status) : q.status}
                    </span>
                  </div>
                </div>
                <table className="w-full text-sm">
                  <caption className="sr-only">{t('lines', { number: q.number })}</caption>
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th scope="col" className="py-1 font-medium">
                        {t('item')}
                      </th>
                      <th scope="col" className="py-1 text-right font-medium">
                        {t('qty')}
                      </th>
                      <th scope="col" className="py-1 text-right font-medium">
                        {t('amount')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.lines.map((l, i) => (
                      <tr key={i} className="border-t">
                        <td className="py-1.5">{l.description}</td>
                        <td className="py-1.5 text-right tabular-nums">{l.quantity}</td>
                        <td className="py-1.5 text-right tabular-nums">
                          {formatMoney(l.lineTotal, q.currency, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {q.terms && <p className="text-sm text-muted-foreground">{q.terms}</p>}
                {q.decisionNote && (
                  <p className="text-sm">{t('yourNote', { note: q.decisionNote })}</p>
                )}
                {(q.status === 'SENT' || q.status === 'EXPIRED') && (
                  <QuoteAnswer quoteId={q.id} canAccept={q.status === 'SENT'} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t('reports')}</h2>
        {reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noReports')}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card shadow-card">
            {reports.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                <a
                  href={`/portal/jobs/${j.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {j.number} {j.title}
                </a>
                <span className="text-sm text-muted-foreground">
                  {formatWhen(j.completedAt, locale, tz)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

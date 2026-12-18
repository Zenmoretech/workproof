import type { Metadata } from 'next';
import { Receipt } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { DownloadPdfLink } from '@/components/shared/DownloadPdfLink';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatDay } from '@/features/jobs/time';
import type { PortalInvoice } from '@/features/portal/types';
import { formatMoney } from '@/lib/format';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Invoices' };

/** The customer's invoices: what was charged, what is paid and what is still due. */
export default async function PortalInvoicesPage() {
  await requirePortal();
  const t = await getTranslations('portal.invoices');
  const td = await getTranslations('portal.documents');
  const tf = await getTranslations('finance.status');
  const tc = await getTranslations('common');
  const locale = await getLocale();
  const invoices = (await serverGet<PortalInvoice[]>('/portal/invoices')) ?? [];

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {invoices.length === 0 ? (
        <EmptyState icon={Receipt} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="space-y-3">
          {invoices.map((i) => (
            <li key={i.id} className="rounded-xl border bg-card shadow-card">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
                  <span>
                    <span className="block font-semibold">{i.number}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[i.job, i.dueAt ? t('due', { day: formatDay(i.dueAt, locale) }) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-lg font-bold tabular-nums">
                      {formatMoney(i.total, i.currency, locale)}
                    </span>
                    <span className="block text-sm">
                      {tf.has(i.status) ? tf(i.status) : i.status} ·{' '}
                      {t('balance', { amount: formatMoney(i.balanceDue, i.currency, locale) })}
                    </span>
                  </span>
                </summary>
                <div className="space-y-2 border-t p-5">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{td('lines', { number: i.number ?? '' })}</caption>
                    <thead className="text-left text-muted-foreground">
                      <tr>
                        <th scope="col" className="py-1 font-medium">
                          {td('item')}
                        </th>
                        <th scope="col" className="py-1 text-right font-medium">
                          {td('qty')}
                        </th>
                        <th scope="col" className="py-1 text-right font-medium">
                          {td('amount')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {i.lines.map((l, n) => (
                        <tr key={n} className="border-t">
                          <td className="py-1.5">{l.description}</td>
                          <td className="py-1.5 text-right tabular-nums">{l.quantity}</td>
                          <td className="py-1.5 text-right tabular-nums">
                            {formatMoney(l.lineTotal, i.currency, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <dl className="grid grid-cols-2 gap-1 text-sm sm:w-72 sm:justify-self-end">
                    <dt className="text-muted-foreground">{t('tax')}</dt>
                    <dd className="text-right tabular-nums">
                      {formatMoney(i.taxTotal, i.currency, locale)}
                    </dd>
                    <dt className="text-muted-foreground">{t('paid')}</dt>
                    <dd className="text-right tabular-nums">
                      {formatMoney(i.amountPaid, i.currency, locale)}
                    </dd>
                  </dl>
                  {i.terms && <p className="text-sm text-muted-foreground">{i.terms}</p>}
                  <DownloadPdfLink
                    href={`/api/v1/portal/invoices/${i.id}/pdf?lang=${locale === 'ta' ? 'ta' : 'en'}`}
                    label={tc('downloadPdf')}
                  />
                  {i.payPath && (
                    <a
                      href={i.payPath}
                      className="inline-flex h-touch items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                    >
                      {t('payOnline')}
                    </a>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

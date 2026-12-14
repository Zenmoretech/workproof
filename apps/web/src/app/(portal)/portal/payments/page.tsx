import type { Metadata } from 'next';
import { CreditCard } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatWhen } from '@/features/jobs/time';
import type { PortalPayment, PortalSummary } from '@/features/portal/types';
import { formatMoney } from '@/lib/format';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Payments' };

/** Payments the company recorded against the customer's invoices. */
export default async function PortalPaymentsPage() {
  await requirePortal();
  const t = await getTranslations('portal.payments');
  const tm = await getTranslations('finance.method');
  const locale = await getLocale();
  const [payments, summary] = await Promise.all([
    serverGet<PortalPayment[]>('/portal/payments').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  const tz = summary?.timeZone ?? 'UTC';

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {payments.length === 0 ? (
        <EmptyState icon={CreditCard} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium">
                  {p.reversal ? t('reversal') : tm.has(p.method) ? tm(p.method) : p.method}
                  {p.invoice ? ` · ${p.invoice}` : ''}
                </p>
                <p className="text-sm text-muted-foreground">
                  {[formatWhen(p.paidAt, locale, tz), p.reference].filter(Boolean).join(' · ')}
                </p>
              </div>
              <p className="font-semibold tabular-nums">
                {formatMoney(p.amount, p.currency, locale)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Invoice } from '@/features/finance/types';
import { formatWhen } from '@/features/jobs/time';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Payments' };

/** Payments received (spec F12: /app/payments), newest first, with the invoice each belongs to. */
export default async function PaymentsPage() {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const tm = await getTranslations('finance.method');
  const locale = await getLocale();
  const invoices =
    (await serverGet<Invoice[]>('/invoices?status=PARTIALLY_PAID,PAID,ISSUED&limit=100')) ?? [];
  const payments = invoices
    .flatMap((i) => i.payments.map((p) => ({ ...p, invoice: i })))
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={t('paymentsTitle')} description={t('paymentsDescription')} />
      {payments.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('invoice.noPayments')}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <span
                className={`font-semibold tabular-nums ${p.reversesId ? 'text-destructive' : ''}`}
              >
                {p.amount} {p.invoice.currency}
              </span>
              <span className="text-muted-foreground">
                {tm(p.method)} · {formatWhen(p.paidAt, locale, me.activeTenant.timezone)}
                {p.source === 'WEBHOOK' ? ` · ${t('invoice.byProvider')}` : ''}
              </span>
              <Link
                href={`/app/invoices/${p.invoice.id}`}
                className="ml-auto font-medium text-primary underline"
              >
                {p.invoice.number} · {p.invoice.customer.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

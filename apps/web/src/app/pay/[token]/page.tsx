import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Alert } from '@/components/shared/Alert';
import { DownloadPdfLink } from '@/components/shared/DownloadPdfLink';
import { PayNow } from '@/features/payments/components/PayNow';
import { formatDay } from '@/features/jobs/time';
import { formatMoney } from '@/lib/format';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pay invoice', robots: { index: false } };

interface PayView {
  company: string;
  customer: string;
  number: string | null;
  status: string;
  currency: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  dueAt: string | null;
  lines: { description: string; quantity: string; lineTotal: string }[];
  canPay: boolean;
  provider: 'stripe' | 'payhere' | null;
}

/**
 * An invoice's pay page (spec F14 "Payments"): reached from the invoice email,
 * text or the customer portal. No account needed; the address is the key.
 */
export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const t = await getTranslations('pay');
  const tf = await getTranslations('finance.status');
  const tc = await getTranslations('common');
  const locale = await getLocale();
  const { token } = await params;
  const { result } = await searchParams;
  const view = /^[0-9a-f]{64}[A-Za-z0-9_-]{32}$/.test(token)
    ? await serverGet<PayView>(`/pay/${token}`).catch(() => null)
    : null;

  if (!view) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-lg place-items-center px-6 text-center">
        <div>
          <h1 className="text-xl font-semibold">{t('invalidTitle')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('invalidBody')}</p>
        </div>
      </main>
    );
  }

  const m = (v: string) => formatMoney(v, view.currency, locale);
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <header>
        <p className="text-sm text-muted-foreground">{view.company}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('title', { number: view.number ?? '' })}
        </h1>
        <p className="mt-1 text-sm">
          {view.customer}
          {view.dueAt ? ` · ${t('due', { day: formatDay(view.dueAt, locale) })}` : ''}
        </p>
      </header>

      {result === 'done' && view.status !== 'PAID' && (
        <Alert tone="success" title={t('thanksPending')} />
      )}
      {result === 'cancelled' && <Alert tone="info" title={t('cancelled')} />}
      {view.status === 'PAID' && <Alert tone="success" title={t('paid')} />}

      <section className="space-y-3 rounded-xl border bg-card shadow-card p-4">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('lines')}</caption>
          <thead className="text-left text-muted-foreground">
            <tr>
              <th scope="col" className="py-1 font-medium">
                {t('item')}
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                {t('amount')}
              </th>
            </tr>
          </thead>
          <tbody>
            {view.lines.map((l, n) => (
              <tr key={n} className="border-t">
                <td className="py-1.5">
                  {l.description}
                  {l.quantity !== '1' && l.quantity !== '1.000' ? ` × ${Number(l.quantity)}` : ''}
                </td>
                <td className="py-1.5 text-right tabular-nums">{m(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="grid grid-cols-2 gap-1 border-t pt-2 text-sm">
          <dt className="text-muted-foreground">{t('total')}</dt>
          <dd className="text-right tabular-nums">{m(view.total)}</dd>
          <dt className="text-muted-foreground">{t('paidSoFar')}</dt>
          <dd className="text-right tabular-nums">{m(view.amountPaid)}</dd>
          <dt className="font-semibold">{t('balance')}</dt>
          <dd className="text-right text-lg font-bold tabular-nums">{m(view.balanceDue)}</dd>
        </dl>
        <p className="text-xs text-muted-foreground">
          {tf.has(view.status) ? tf(view.status) : view.status}
        </p>
      </section>

      <DownloadPdfLink
        href={`/api/v1/pay/${token}/pdf?lang=${locale === 'ta' ? 'ta' : 'en'}`}
        label={tc('downloadPdf')}
      />

      {view.canPay ? (
        <div className="space-y-2">
          <PayNow token={token} label={t('payNow', { amount: m(view.balanceDue) })} />
          <p className="text-xs text-muted-foreground">
            {t(view.provider === 'payhere' ? 'viaPayHere' : 'viaStripe')}
          </p>
        </div>
      ) : (
        view.status !== 'PAID' &&
        view.status !== 'VOID' && <p className="text-sm text-muted-foreground">{t('notOnline')}</p>
      )}
    </main>
  );
}

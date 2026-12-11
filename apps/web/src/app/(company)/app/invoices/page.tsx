import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { DocumentList } from '@/features/finance/components/DocumentView';
import { NewDocumentForm, TaxRateForm } from '@/features/finance/components/FinanceForms';
import { documentFormData } from '@/features/finance/server';
import type { Invoice, TaxRate } from '@/features/finance/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Invoices' };

const STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'OVERDUE', 'PAID', 'VOID'];

/** Invoices (spec F12: /app/invoices), with tax rates for finance staff. */
export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; status?: string; customerId?: string; jobId?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const ts = await getTranslations('finance.status');
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];
  const status = sp.status && STATUSES.includes(sp.status) ? sp.status : '';
  const [invoices, taxRates] = await Promise.all([
    serverGet<Invoice[]>(`/invoices?limit=100${status ? `&status=${status}` : ''}`).then(
      (x) => x ?? [],
    ),
    serverGet<TaxRate[]>('/tax-rates').then((x) => x ?? []),
  ]);
  const canIssue = perms.includes('invoice.issue');
  const form = canIssue && sp.new !== undefined ? await documentFormData(perms) : null;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title={t('invoicesTitle')}
        description={t('invoicesDescription')}
        actions={
          canIssue && !form ? (
            <a
              href="/app/invoices?new"
              className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t('newInvoice')}
            </a>
          ) : undefined
        }
      />
      {form && (
        <NewDocumentForm
          kind="invoice"
          customers={form.customers}
          jobs={form.jobs}
          taxRates={form.taxRates}
          currency={me.activeTenant.baseCurrency}
          defaultCustomerId={sp.customerId}
          defaultJobId={sp.jobId}
        />
      )}
      <nav aria-label={t('statusFilter')} className="flex flex-wrap gap-2">
        {['', ...STATUSES].map((s) => (
          <a
            key={s || 'all'}
            href={s ? `/app/invoices?status=${s}` : '/app/invoices'}
            aria-current={s === status ? 'page' : undefined}
            className={`inline-flex h-9 items-center rounded-full border px-3 text-sm ${s === status ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
          >
            {s ? ts(s) : t('all')}
          </a>
        ))}
      </nav>
      <DocumentList docs={invoices} base="/app/invoices" />
      {canIssue && (
        <section
          className="space-y-3 rounded-xl border bg-card shadow-card p-4"
          aria-labelledby="tax-heading"
        >
          <h2 id="tax-heading" className="text-base font-semibold">
            {t('tax.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('tax.hint')}</p>
          {taxRates.length > 0 && (
            <ul className="text-sm">
              {taxRates.map((r) => (
                <li key={r.id}>
                  {r.countryCode} · {r.name} {r.ratePercent}% · {r.validFrom} –{' '}
                  {r.validTo ?? t('tax.open')}
                  {r.current ? ` · ${t('tax.current')}` : ''}
                </li>
              ))}
            </ul>
          )}
          <TaxRateForm countryCode={me.activeTenant.countryCode} />
        </section>
      )}
    </div>
  );
}

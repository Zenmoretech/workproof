import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { DownloadPdfLink } from '@/components/shared/DownloadPdfLink';
import { DocumentView } from '@/features/finance/components/DocumentView';
import { PrintButton } from '@/features/finance/components/PrintButton';
import type { Invoice } from '@/features/finance/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Invoice document' };

/** The invoice as a document to print or save as PDF (spec §5 "downloadable document"). */
export default async function InvoiceDocumentPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const tc = await getTranslations('common');
  const locale = await getLocale();
  const { invoiceId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) notFound();
  const invoice = await serverGet<Invoice>(`/invoices/${invoiceId}`);
  if (!invoice || invoice.status === 'DRAFT') notFound();

  return (
    <article className="mx-auto max-w-3xl space-y-6 bg-background p-6 print:p-0">
      <div className="flex flex-wrap gap-3 print:hidden">
        <PrintButton />
        <DownloadPdfLink
          href={`/api/v1/invoices/${invoice.id}/pdf?lang=${locale === 'ta' ? 'ta' : 'en'}`}
          label={tc('downloadPdf')}
        />
      </div>
      <header className="flex flex-wrap justify-between gap-4">
        <div>
          <p className="text-xl font-semibold">{me.activeTenant.name}</p>
          <p className="text-sm text-muted-foreground">{me.activeTenant.countryCode}</p>
        </div>
        <div className="text-right">
          <h1 className="text-2xl font-semibold">
            {t('invoice.heading', { number: invoice.number ?? '' })}
          </h1>
          <p className="text-sm">
            {t('invoice.issuedOn', { date: invoice.issuedAt?.slice(0, 10) ?? '' })}
          </p>
          <p className="text-sm">{t('invoice.dueOn', { date: invoice.dueAt ?? '' })}</p>
          {invoice.status === 'VOID' && (
            <p className="font-semibold text-destructive">{t('status.VOID')}</p>
          )}
        </div>
      </header>
      <section>
        <h2 className="text-sm font-semibold">{t('invoice.billTo')}</h2>
        <p>{invoice.customer.name}</p>
        {invoice.customer.billingAddress && (
          <p className="whitespace-pre-wrap text-sm">{invoice.customer.billingAddress}</p>
        )}
      </section>
      <DocumentView doc={invoice} />
      {invoice.notes && <p className="whitespace-pre-wrap text-sm">{invoice.notes}</p>}
    </article>
  );
}

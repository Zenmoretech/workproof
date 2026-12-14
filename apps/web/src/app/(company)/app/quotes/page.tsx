import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { DocumentList } from '@/features/finance/components/DocumentView';
import { aiFeatures } from '@/features/ai/server';
import { NewDocumentForm } from '@/features/finance/components/FinanceForms';
import { documentFormData } from '@/features/finance/server';
import type { Quote } from '@/features/finance/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Quotes' };

/** Quotes (spec F12: /app/quotes). */
export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; customerId?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];
  const quotes = (await serverGet<Quote[]>('/quotes?limit=100')) ?? [];
  const canCreate = perms.includes('quote.create');
  const form = canCreate && sp.new !== undefined ? await documentFormData(perms) : null;
  const ai = form ? await aiFeatures() : new Set<string>();

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title={t('quotesTitle')}
        description={t('quotesDescription')}
        actions={
          canCreate && !form ? (
            <a
              href="/app/quotes?new"
              className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t('newQuote')}
            </a>
          ) : undefined
        }
      />
      {form && (
        <NewDocumentForm
          kind="quote"
          customers={form.customers}
          taxRates={form.taxRates}
          currency={me.activeTenant.baseCurrency}
          defaultCustomerId={sp.customerId}
          aiSuggest={ai.has('quote_suggest')}
        />
      )}
      <DocumentList docs={quotes} base="/app/quotes" />
    </div>
  );
}

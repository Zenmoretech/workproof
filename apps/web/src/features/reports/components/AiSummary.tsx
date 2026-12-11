'use client';

import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';

interface Draft {
  draft: string;
  aiGenerated: true;
  notice: string;
  sources: Record<string, unknown>;
  model: string;
}

/**
 * AI-written draft summary (spec F15): clearly labelled, with the figures it was
 * given, and never sent anywhere. The person reads and decides what to share.
 */
export function AiSummary({ from, to }: { from: string; to: string }) {
  const t = useTranslations('reports.ai');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-4"
      aria-labelledby="ai-heading"
    >
      <h2 id="ai-heading" className="flex items-center gap-2 text-base font-semibold">
        <Sparkles aria-hidden className="size-4" />
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('hint')}</p>
      {error && <Alert tone="info" title={error} />}
      <Button
        variant="outline"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setDraft(await api.post<Draft>('/ai/report-summary', { from, to }));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('write')}
      </Button>
      {draft && (
        <div className="space-y-2 rounded-md border-l-4 border-primary bg-accent/50 p-3">
          <p className="text-xs font-semibold uppercase">{t('label', { model: draft.model })}</p>
          <p className="whitespace-pre-wrap text-sm">{draft.draft}</p>
          <details className="text-xs">
            <summary className="cursor-pointer">{t('sources')}</summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">
              {JSON.stringify(draft.sources, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </section>
  );
}

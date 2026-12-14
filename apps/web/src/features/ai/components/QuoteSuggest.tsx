'use client';

import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';
import { AiBadge } from './AiBadge';

export interface SuggestedLine {
  description: string;
  quantity: string;
  unitPrice: string | null;
  fromPriceList: boolean;
}
interface Reply {
  lines: SuggestedLine[];
  note: string | null;
  priceListSize: number;
  model: string;
}

/**
 * Quote suggestion (spec §16: an authorised user approves price and terms).
 * Adds suggested lines to the quote being written; prices come only from the
 * company's own earlier quotes and invoices, and lines without one stay blank.
 */
export function QuoteSuggest({ onLines }: { onLines: (lines: SuggestedLine[]) => void }) {
  const t = useTranslations('ai.quote');
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<Reply | null>(null);

  return (
    <section
      className="space-y-2 rounded-xl border border-primary/30 bg-accent/40 p-3"
      aria-labelledby={`${id}-h`}
    >
      <h3 id={`${id}-h`} className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles aria-hidden className="size-4" />
        {t('title')}
      </h3>
      <label htmlFor={`${id}-text`} className="block text-sm text-muted-foreground">
        {t('hint')}
      </label>
      <textarea
        id={`${id}-text`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        maxLength={2000}
        className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
      />
      <Button
        type="button"
        variant="outline"
        disabled={busy || text.trim().length < 3}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await api.post<Reply>('/ai/quote-suggestion', { text });
            setReply(r);
            if (r.lines.length) onLines(r.lines);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('suggest')}
      </Button>
      {error && <Alert tone="info" title={error} />}
      {reply && (
        <div className="space-y-1 rounded-md border-l-4 border-primary bg-card p-3 text-sm">
          <AiBadge>{t('label', { model: reply.model })}</AiBadge>
          <p>
            {reply.lines.length
              ? t('added', {
                  count: reply.lines.length,
                  unpriced: reply.lines.filter((l) => !l.unitPrice).length,
                })
              : t('none')}
          </p>
          {reply.priceListSize === 0 && <p>{t('noHistory')}</p>}
          {reply.note && <p className="text-muted-foreground">{reply.note}</p>}
        </div>
      )}
    </section>
  );
}

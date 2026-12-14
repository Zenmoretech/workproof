'use client';

import { MessageCircleQuestion } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';
import { AiBadge } from './AiBadge';

interface Answer {
  answer: string;
  lookup: string | null;
  sources: { ref: string; type: string; id: string; label: string; href: string }[];
  model: string;
}

/** Business Q&A (spec §16: permission-filtered data retrieval and cited records). */
export function AskPanel() {
  const t = useTranslations('ai.ask');
  const id = useId();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
      aria-labelledby={`${id}-h`}
    >
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-base font-semibold">
        <MessageCircleQuestion aria-hidden className="size-4" />
        {t('title')}
      </h2>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            setAnswer(await api.post<Answer>('/ai/ask', { question }));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor={`${id}-q`} className="sr-only">
          {t('title')}
        </label>
        <input
          id={`${id}-q`}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder={t('placeholder')}
          className="h-touch flex-1 rounded-xl border border-input bg-card px-3 text-base"
        />
        <Button type="submit" disabled={busy || question.trim().length < 3} aria-busy={busy}>
          {t('ask')}
        </Button>
      </form>
      {error && <Alert tone="info" title={error} />}
      {answer && (
        <div
          className="space-y-2 rounded-md border-l-4 border-primary bg-accent/50 p-3"
          data-testid="ai-answer"
        >
          <AiBadge>{t('label', { model: answer.model })}</AiBadge>
          <p className="whitespace-pre-wrap text-sm">{answer.answer}</p>
          {answer.sources.length > 0 && (
            <div className="text-sm">
              <p className="font-medium">{t('sources')}</p>
              <ul className="list-disc pl-5">
                {answer.sources.map((s) => (
                  <li key={s.id}>
                    <Link href={s.href} className="text-primary underline-offset-4 hover:underline">
                      {s.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t('check')}</p>
        </div>
      )}
    </section>
  );
}

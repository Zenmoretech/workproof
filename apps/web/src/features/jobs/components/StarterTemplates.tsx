'use client';

import { Check, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';

export interface Starter {
  key: string;
  category: string;
  name: string;
  description: string;
  defaultDurationMinutes: number;
  checklistItems: number;
  added: boolean;
}

/**
 * Industry starter templates (Release 1.1): a job type with its checklist and
 * photo rules in one click. The company's own business type is shown first.
 */
export function StarterTemplates({
  starters,
  businessCategory,
}: {
  starters: Starter[];
  businessCategory: string | null;
}) {
  const t = useTranslations('jobSetup.starters');
  const tc = useTranslations('jobSetup.starters.category');
  const tj = useTranslations('jobs');
  const hydrated = useHydrated();
  const { busy, formError, run } = useApiForm();
  const [adding, setAdding] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const mine = starters.filter((s) => s.category === businessCategory);
  const shown = showAll || mine.length === 0 ? starters : mine;

  function add(key: string) {
    setAdding(key);
    void run(async () => {
      await api.post(`/job-types/starters/${key}`);
      window.location.reload();
    });
  }

  return (
    <section
      aria-labelledby="starters-heading"
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="starters-heading" className="flex items-center gap-2 text-base font-semibold">
            <Sparkles aria-hidden className="size-4 text-primary" />
            {t('title')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {mine.length > 0 && mine.length < starters.length && (
          <Button variant="ghost" className="h-9" onClick={() => setShowAll((v) => !v)}>
            {showAll ? t('showMine') : t('showAll')}
          </Button>
        )}
      </div>
      {formError && <Alert tone="error" title={formError} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {shown.map((s) => (
          <li key={s.key} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex-1">
              <p className="font-medium">{s.name}</p>
              <p className="text-xs text-muted-foreground">
                {tc(s.category)} · {tj('minutes', { count: s.defaultDurationMinutes })} ·{' '}
                {t('items', { count: s.checklistItems })}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{s.description}</p>
            </div>
            {s.added ? (
              <p className="flex items-center gap-1 text-sm text-success">
                <Check aria-hidden className="size-4" />
                {t('added')}
              </p>
            ) : (
              <Button
                variant="outline"
                className="h-9 self-start"
                disabled={!hydrated || busy}
                aria-busy={busy && adding === s.key}
                onClick={() => add(s.key)}
              >
                {t('add', { name: s.name })}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

'use client';

import { Lightbulb } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';

interface Suggestion {
  userId: string;
  name: string;
  alreadyAssigned: boolean;
  facts: {
    available: boolean;
    onLeave: boolean;
    clashes: string[];
    jobsThatDay: number;
    sameTypeDone: number;
    skillMatch: boolean;
    nearestKm: number | null;
  };
}

/** Dispatch suggestion (spec §16: the dispatcher chooses or overrides). */
export function DispatchSuggest({
  jobId,
  onPick,
}: {
  jobId: string;
  onPick: (userId: string) => void;
}) {
  const t = useTranslations('ai.dispatch');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<{ suggestions: Suggestion[]; scheduled: boolean } | null>(null);

  return (
    <div className="space-y-2 rounded-xl border border-primary/30 bg-accent/40 p-3">
      <Button
        type="button"
        variant="outline"
        className="h-9"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setList(await api.post('/ai/dispatch-suggestion', { jobId }));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Lightbulb aria-hidden className="size-4" />
        {t('suggest')}
      </Button>
      {error && <Alert tone="info" title={error} />}
      {list && (
        <div className="space-y-2 text-sm" data-testid="dispatch-suggestions">
          <p className="text-xs text-muted-foreground">{t('basis')}</p>
          {!list.scheduled && <p>{t('notScheduled')}</p>}
          <ol className="space-y-2">
            {list.suggestions.map((s) => {
              const f = s.facts;
              const facts = [
                f.onLeave ? t('onLeave') : null,
                f.clashes.length ? t('clashes', { jobs: f.clashes.join(', ') }) : null,
                list.scheduled ? t('jobsThatDay', { count: f.jobsThatDay }) : null,
                f.sameTypeDone ? t('sameType', { count: f.sameTypeDone }) : null,
                f.skillMatch ? t('skill') : null,
                f.nearestKm !== null ? t('distance', { km: f.nearestKm }) : null,
              ].filter(Boolean);
              return (
                <li key={s.userId} className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-medium">{s.name}</span>
                    {!f.available && <span className="text-warning"> · {t('busy')}</span>}
                    <span className="block text-xs text-muted-foreground">{facts.join(' · ')}</span>
                  </span>
                  {s.alreadyAssigned ? (
                    <span className="text-xs text-muted-foreground">{t('assigned')}</span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8"
                      onClick={() => onPick(s.userId)}
                    >
                      {t('pick')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

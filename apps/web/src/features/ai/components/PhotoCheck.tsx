'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';
import { AiBadge } from './AiBadge';

interface Result {
  flags: { code: string; note: string | null; by: 'measured' | 'ai' }[];
  summary: string | null;
  measurements: { brightness: number; sharpness: number };
  model: string;
}

/** Image quality flags (spec §16: the inspector makes the final decision). */
export function PhotoCheck({ jobId, evidenceId }: { jobId: string; evidenceId: string }) {
  const t = useTranslations('ai.photo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        className="h-9"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setResult(await api.post<Result>(`/ai/jobs/${jobId}/evidence/${evidenceId}/check`, {}));
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('check')}
      </Button>
      {error && <Alert tone="info" title={error} />}
      {result && (
        <div
          className="space-y-1 rounded-md border-l-4 border-primary bg-accent/50 p-2 text-sm"
          data-testid="photo-check"
        >
          <AiBadge>{t('label', { model: result.model })}</AiBadge>
          {result.flags.length === 0 ? (
            <p>{t('fine')}</p>
          ) : (
            <ul className="list-disc pl-5">
              {result.flags.map((f) => (
                <li key={f.code}>
                  {t(`flag.${f.code}`)}
                  {f.note ? ` (${f.note})` : ''}
                  <span className="text-xs text-muted-foreground">
                    {' '}
                    · {t(f.by === 'measured' ? 'byMeasured' : 'byAi')}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.summary && <p className="text-muted-foreground">{result.summary}</p>}
          <p className="text-xs text-muted-foreground">{t('decide')}</p>
        </div>
      )}
    </div>
  );
}

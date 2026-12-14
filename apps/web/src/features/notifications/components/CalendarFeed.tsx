'use client';

import { CalendarSync } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';

export interface CalendarFeedState {
  available: boolean;
  active: boolean;
  url: string | null;
}

/**
 * "My jobs in my own calendar" (spec F14 "Calendar"): a private address that
 * Google Calendar, Outlook or Apple Calendar subscribe to. The address is shown
 * once; making a new one stops the old one.
 */
export function CalendarFeed({ initial }: { initial: CalendarFeedState }) {
  const t = useTranslations('notifications.calendarFeed');
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!state.available && !state.active) return null;

  async function act(fn: () => Promise<CalendarFeedState>) {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      setState(await fn());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-4"
      aria-labelledby="calendar-feed"
    >
      <div className="flex items-start gap-3">
        <CalendarSync aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="space-y-1">
          <h2 id="calendar-feed" className="text-base font-semibold">
            {t('title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
      </div>
      {error && <Alert tone="error" title={error} />}
      {state.url && (
        <div className="space-y-2">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t('address')}</span>
            <input
              readOnly
              value={state.url}
              onFocus={(e) => e.currentTarget.select()}
              className="h-touch w-full rounded-xl border border-input bg-muted px-3 font-mono text-xs"
            />
          </label>
          <p className="text-xs text-muted-foreground">{t('howTo')}</p>
          <p className="text-xs text-muted-foreground">{t('keepPrivate')}</p>
        </div>
      )}
      {state.active && !state.url && <p className="text-sm">{t('isOn')}</p>}
      <div className="flex flex-wrap gap-2">
        {state.url && (
          <Button
            variant="outline"
            onClick={() =>
              void navigator.clipboard?.writeText(state.url!).then(() => setCopied(true))
            }
          >
            {copied ? t('copied') : t('copy')}
          </Button>
        )}
        {state.available && (
          <Button
            variant={state.active ? 'outline' : 'primary'}
            disabled={busy}
            onClick={() => void act(() => api.post<CalendarFeedState>('/calendar-feeds/me'))}
          >
            {state.active ? t('newAddress') : t('turnOn')}
          </Button>
        )}
        {state.active && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(() => api.send<CalendarFeedState>('DELETE', '/calendar-feeds/me'))
            }
          >
            {t('turnOff')}
          </Button>
        )}
      </div>
    </section>
  );
}

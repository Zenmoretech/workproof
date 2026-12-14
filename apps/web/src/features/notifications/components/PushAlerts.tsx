'use client';

import { BellRing } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';
import {
  currentPushState,
  turnPushOff,
  turnPushOn,
  type PushSettings,
  type PushState,
} from '../push';

/**
 * "Alerts on this phone" (spec §17 push channel): switch Web Push on or off for
 * this browser and send a test alert. Hidden when the site has no push keys.
 */
export function PushAlerts({ settings }: { settings: PushSettings | null }) {
  const t = useTranslations('notifications.push');
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    currentPushState()
      .then((s) => live && setState(s))
      .catch(() => live && setState('unsupported'));
    return () => {
      live = false;
    };
  }, []);

  if (!settings?.enabled || !settings.publicKey) return null;

  async function act(fn: () => Promise<PushState>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      const next = await fn();
      setState(next);
      setMessage(
        next === 'blocked'
          ? { tone: 'error', text: t('blocked') }
          : { tone: 'success', text: done },
      );
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : t('failed') });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.post<{ devices: number; sent: number }>('/notifications/push/test');
      setMessage(
        r.sent > 0
          ? { tone: 'success', text: t('testSent') }
          : { tone: 'error', text: t('testFailed') },
      );
    } catch {
      setMessage({ tone: 'error', text: t('testFailed') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-4"
      aria-labelledby="push-alerts"
    >
      <div className="flex items-start gap-3">
        <BellRing aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="space-y-1">
          <h2 id="push-alerts" className="text-base font-semibold">
            {t('title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
      </div>
      {message && <Alert tone={message.tone} title={message.text} />}
      {state === 'unsupported' && <Alert tone="info" title={t('unsupported')} />}
      {state === 'blocked' && !message && <Alert tone="warning" title={t('blocked')} />}
      <div className="flex flex-wrap gap-2">
        {state === 'off' && (
          <Button
            disabled={busy}
            onClick={() => void act(() => turnPushOn(settings.publicKey!), t('turnedOn'))}
          >
            {t('turnOn')}
          </Button>
        )}
        {state === 'on' && (
          <>
            <Button variant="outline" disabled={busy} onClick={() => void test()}>
              {t('test')}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void act(turnPushOff, t('turnedOff'))}
            >
              {t('turnOff')}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

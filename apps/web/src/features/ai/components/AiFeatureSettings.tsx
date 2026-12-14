'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';
import type { AiSettings } from '../types';

/**
 * Settings > Integrations: switch each AI feature on or off (spec §16). Features
 * that use a model only work once the AI assistant connection above is set up.
 */
export function AiFeatureSettings({
  initial,
  canManage,
}: {
  initial: AiSettings;
  canManage: boolean;
}) {
  const t = useTranslations('ai.settings');
  const tf = useTranslations('ai.feature');
  const [settings, setSettings] = useState(initial);
  const [on, setOn] = useState<string[]>(initial.features);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
      aria-labelledby="ai-features-heading"
    >
      <h2 id="ai-features-heading" className="text-base font-semibold">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('hint')}</p>
      <p className="text-sm">
        {settings.connected
          ? t('connected', { service: settings.service ?? '', model: settings.model ?? '' })
          : t('notConnected')}
      </p>
      {message && <Alert tone={message.tone} title={message.text} />}
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMessage(null);
          try {
            const next = await api.put<AiSettings>('/ai/settings', { features: on });
            setSettings(next);
            setOn(next.features);
            setMessage({ tone: 'success', text: t('saved') });
          } catch (err) {
            setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : t('error') });
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="space-y-2" disabled={!canManage}>
          <legend className="sr-only">{t('title')}</legend>
          {settings.catalogue.map((f) => (
            <label key={f.key} className="flex min-h-touch items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-5"
                name="feature"
                value={f.key}
                checked={on.includes(f.key)}
                onChange={(e) =>
                  setOn((list) =>
                    e.target.checked ? [...list, f.key] : list.filter((x) => x !== f.key),
                  )
                }
              />
              <span>
                <span className="font-medium">{tf(`${f.key}.name`)}</span>
                <span className="block text-muted-foreground">{tf(`${f.key}.about`)}</span>
                <span className="block text-xs text-muted-foreground">
                  {f.needsModel
                    ? settings.connected
                      ? t('usesModel')
                      : t('needsModel')
                    : t('rulesOnly')}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {canManage && (
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('save')}
          </Button>
        )}
      </form>
    </section>
  );
}

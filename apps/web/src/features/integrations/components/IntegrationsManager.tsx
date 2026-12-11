'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';

export interface IntegrationView {
  provider: string;
  category: string;
  ready: boolean;
  status: 'CONNECTED' | 'ERROR' | 'DISCONNECTED';
  fields: { key: string; secret: boolean; isSet?: boolean; value?: string | null }[];
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  connectedAt: string | null;
}

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

/**
 * Settings > Integrations (spec F14): status, last sync and last error per
 * provider. Secrets can be replaced, never read back: a stored secret shows only
 * as "saved".
 */
export function IntegrationsManager({
  items: initial,
  paymentWebhookUrl,
}: {
  items: IntegrationView[];
  /** Where the payment provider sends signed events for this company. */
  paymentWebhookUrl: string;
}) {
  const t = useTranslations('integrations');
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<IntegrationView[]>) {
    setBusy(true);
    setError(null);
    try {
      setItems(await fn());
      setEditing(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((i) => (
          <li
            key={i.provider}
            className="space-y-2 rounded-xl border bg-card shadow-card p-4"
            data-testid="integration"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{t(`provider.${i.provider}`)}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${i.status === 'CONNECTED' ? 'bg-success/15' : i.status === 'ERROR' ? 'bg-destructive/10 text-destructive' : 'bg-muted'}`}
              >
                {t(`status.${i.status}`)}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{t(`about.${i.provider}`)}</p>
            {!i.ready && <p className="text-xs text-muted-foreground">{t('notYetUsed')}</p>}
            {i.lastError && <Alert tone="warning" title={t('lastError', { error: i.lastError })} />}
            {i.lastSyncAt && (
              <p className="text-xs text-muted-foreground">
                {t('lastSync', { when: new Date(i.lastSyncAt).toLocaleString() })}
              </p>
            )}
            {i.provider === 'payments' && i.status !== 'DISCONNECTED' && (
              <p className="break-all text-xs">{t('webhookUrl', { url: paymentWebhookUrl })}</p>
            )}
            {editing === i.provider ? (
              <Form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const values = Object.fromEntries(
                    i.fields.map((x) => [x.key, String(f.get(x.key) ?? '')]),
                  );
                  void run(() =>
                    api.put<IntegrationView[]>(`/integrations/${i.provider}`, { values }),
                  );
                }}
                className="space-y-2"
              >
                {i.fields.map((x) => (
                  <label key={x.key} className="block space-y-1 text-sm font-medium">
                    <span>{t(`field.${x.key}`)}</span>
                    <input
                      name={x.key}
                      type={x.secret ? 'password' : 'text'}
                      autoComplete="off"
                      defaultValue={x.secret ? '' : (x.value ?? '')}
                      placeholder={x.secret && x.isSet ? t('savedSecret') : ''}
                      className={control}
                    />
                  </label>
                ))}
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    {t('save')}
                  </Button>
                  <Button variant="outline" onClick={() => setEditing(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              </Form>
            ) : (
              <div className="flex gap-2">
                <Button variant="outline" className="h-9" onClick={() => setEditing(i.provider)}>
                  {t(i.status === 'DISCONNECTED' ? 'connect' : 'update')}
                </Button>
                {i.status !== 'DISCONNECTED' && (
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        api.post<IntegrationView[]>(`/integrations/${i.provider}/disconnect`),
                      )
                    }
                  >
                    {t('disconnect')}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

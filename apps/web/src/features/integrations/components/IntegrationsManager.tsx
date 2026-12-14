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
  fields: {
    key: string;
    secret: boolean;
    isSet?: boolean;
    value?: string | null;
    choices?: string[];
    optional?: boolean;
  }[];
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  connectedAt: string | null;
}

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

/** Connections that can be tried from here, and whether the try needs a phone number. */
const TESTABLE: Record<string, { phone: boolean }> = {
  sms: { phone: true },
  whatsapp: { phone: true },
  maps: { phone: false },
  stripe: { phone: false },
};
/** Providers that send us signed messages, and so need an address to send them to. */
const WEBHOOK_PROVIDERS = ['payments', 'stripe', 'payhere'];

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

/**
 * Settings > Integrations (spec F14): status, last sync and last error per
 * provider. Secrets can be replaced, never read back: a stored secret shows only
 * as "saved". Each connection is off until it is connected here.
 */
export function IntegrationsManager({
  items: initial,
  webhookBase,
  tenantId,
}: {
  items: IntegrationView[];
  /** Where providers send signed messages, without the provider and company. */
  webhookBase: string;
  tenantId: string;
}) {
  const t = useTranslations('integrations');
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ provider: string; ok: boolean; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<IntegrationView[]>) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setItems(await fn());
      setEditing(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  async function tryIt(provider: string, to?: string) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.post<{ ok: boolean; error: string | null; items: IntegrationView[] }>(
        `/integrations/${provider}/test`,
        to ? { to } : {},
      );
      setItems(r.items);
      setResult({
        provider,
        ok: r.ok,
        text: r.ok ? t('tryWorked') : t('tryFailed', { error: r.error ?? '' }),
      });
    } catch (err) {
      setResult({
        provider,
        ok: false,
        text: err instanceof ApiError ? err.message : t('error'),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((i) => {
          const on = i.status !== 'DISCONNECTED';
          const testable = TESTABLE[i.provider];
          return (
            <li
              key={i.provider}
              className="space-y-2 rounded-xl border bg-card shadow-card p-4"
              data-testid="integration"
              data-provider={i.provider}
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
              {i.lastError && (
                <Alert tone="warning" title={t('lastError', { error: i.lastError })} />
              )}
              {i.lastSyncAt && (
                <p className="text-xs text-muted-foreground">
                  {t('lastSync', { when: new Date(i.lastSyncAt).toLocaleString() })}
                </p>
              )}
              {WEBHOOK_PROVIDERS.includes(i.provider) && on && (
                <p className="break-all text-xs">
                  {t('webhookUrl', { url: `${webhookBase}/${i.provider}/${tenantId}` })}
                </p>
              )}
              {i.provider === 'calendar' && on && (
                <p className="text-xs text-muted-foreground">{t('calendarHint')}</p>
              )}
              {i.provider === 'accounting' && on && <AccountingExport />}
              {result?.provider === i.provider && (
                <Alert tone={result.ok ? 'success' : 'error'} title={result.text} />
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
                  {i.fields.length === 0 && (
                    <p className="text-sm text-muted-foreground">{t('nothingToFill')}</p>
                  )}
                  {i.fields.map((x) => (
                    <label key={x.key} className="block space-y-1 text-sm font-medium">
                      <span>
                        {t(`field.${x.key}`)}
                        {x.optional && (
                          <span className="font-normal text-muted-foreground">
                            {' '}
                            {t('optional')}
                          </span>
                        )}
                      </span>
                      {x.choices ? (
                        <select
                          name={x.key}
                          defaultValue={x.value || x.choices[0]}
                          className={control}
                        >
                          {x.choices.map((c) => (
                            <option key={c} value={c}>
                              {t(`choice.${c}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          name={x.key}
                          type={x.secret ? 'password' : 'text'}
                          autoComplete="off"
                          required={!x.secret && !x.optional}
                          defaultValue={x.secret ? '' : (x.value ?? '')}
                          placeholder={x.secret && x.isSet ? t('savedSecret') : ''}
                          className={control}
                        />
                      )}
                    </label>
                  ))}
                  <div className="flex gap-2">
                    <Button type="submit" disabled={busy}>
                      {t(i.fields.length === 0 ? 'switchOn' : 'save')}
                    </Button>
                    <Button variant="outline" onClick={() => setEditing(null)}>
                      {t('cancel')}
                    </Button>
                  </div>
                </Form>
              ) : (
                <div className="space-y-2">
                  {testable && on && (
                    <Form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const to = new FormData(e.currentTarget).get('to');
                        void tryIt(i.provider, to ? String(to) : undefined);
                      }}
                    >
                      {testable.phone && (
                        <label className="block min-w-0 flex-1 space-y-1 text-sm font-medium">
                          <span>{t('testPhone')}</span>
                          <input
                            name="to"
                            type="tel"
                            required
                            autoComplete="tel"
                            className={control}
                          />
                        </label>
                      )}
                      <Button type="submit" variant="outline" className="h-9" disabled={busy}>
                        {t(testable.phone ? 'sendTest' : 'tryIt')}
                      </Button>
                    </Form>
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() => setEditing(i.provider)}
                    >
                      {t(!on ? 'connect' : 'update')}
                    </Button>
                    {on && (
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
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Download issued invoices for Xero or QuickBooks (spec F14 "Accounting"). */
function AccountingExport() {
  const t = useTranslations('integrations.export');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [format, setFormat] = useState<'xero' | 'quickbooks'>('xero');
  const href = `/api/v1/invoices/accounting-export?from=${from}&to=${to}&format=${format}`;
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{t('title')}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block space-y-1 text-xs font-medium">
          <span>{t('from')}</span>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={control}
          />
        </label>
        <label className="block space-y-1 text-xs font-medium">
          <span>{t('to')}</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={control}
          />
        </label>
        <label className="block space-y-1 text-xs font-medium">
          <span>{t('format')}</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as 'xero' | 'quickbooks')}
            className={control}
          >
            <option value="xero">Xero</option>
            <option value="quickbooks">QuickBooks</option>
          </select>
        </label>
      </div>
      <a
        href={href}
        download
        className="inline-flex h-9 items-center rounded-lg border border-input bg-card px-3 text-sm font-semibold shadow-card hover:bg-accent/60"
      >
        {t('download')}
      </a>
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
    </fieldset>
  );
}

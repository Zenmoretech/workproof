'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';
import type { PortalSite } from '../types';

const text = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? '').trim();
  return v === '' ? null : v;
};

/** A service request (with site and preferred day) or a support message, sent to the company. */
export function RequestForm({
  kind,
  sites = [],
}: {
  kind: 'SERVICE' | 'SUPPORT';
  sites?: PortalSite[];
}) {
  const t = useTranslations('portal.requestForm');
  const id = useId();
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api.post('/portal/requests', {
        kind,
        subject: text(f, 'subject'),
        details: text(f, 'details'),
        siteId: kind === 'SERVICE' ? text(f, 'siteId') : null,
        preferredDate: kind === 'SERVICE' ? text(f, 'preferredDate') : null,
      });
      window.location.reload();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card p-5 shadow-card">
      <h2 className="text-base font-semibold">
        {kind === 'SERVICE' ? t('serviceTitle') : t('supportTitle')}
      </h2>
      {formError && <Alert tone="error" title={formError} />}
      <Field label={t('subject')} error={fieldErrors.subject}>
        {(a) => (
          <Input
            id={a.id}
            name="subject"
            required
            minLength={3}
            maxLength={160}
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
          />
        )}
      </Field>
      <div className="space-y-1">
        <label htmlFor={`${id}-details`} className="text-sm font-medium">
          {kind === 'SERVICE' ? t('details') : t('message')}
        </label>
        <textarea
          id={`${id}-details`}
          name="details"
          rows={4}
          required
          minLength={3}
          maxLength={4000}
          aria-invalid={!!fieldErrors.details}
          className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
        />
        {fieldErrors.details && <p className="text-sm text-destructive">{fieldErrors.details}</p>}
      </div>
      {kind === 'SERVICE' && (
        <div className="grid gap-4 sm:grid-cols-2">
          {sites.length > 0 && (
            <Field label={t('site')} error={fieldErrors.siteId}>
              {(a) => (
                <Select id={a.id} name="siteId" defaultValue="" aria-describedby={a.describedBy}>
                  <option value="">{t('anySite')}</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label={t('preferredDate')} error={fieldErrors.preferredDate}>
            {(a) => (
              <Input
                id={a.id}
                name="preferredDate"
                type="date"
                aria-invalid={a.invalid}
                aria-describedby={a.describedBy}
              />
            )}
          </Field>
        </div>
      )}
      <Button type="submit" disabled={busy} aria-busy={busy}>
        {t('send')}
      </Button>
    </Form>
  );
}

/** The customer accepts or declines a sent quote, with an optional note. */
export function QuoteAnswer({ quoteId, canAccept }: { quoteId: string; canAccept: boolean }) {
  const t = useTranslations('portal.documents');
  const id = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'accept' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(decision: 'accept' | 'reject') {
    setBusy(decision);
    setError(null);
    try {
      await api.post(`/portal/quotes/${quoteId}/${decision}`, { note: note.trim() || null });
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error'));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2 border-t pt-3">
      {error && <Alert tone="error" title={error} />}
      <label htmlFor={`${id}-note`} className="text-sm font-medium">
        {t('note')}
      </label>
      <textarea
        id={`${id}-note`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={1000}
        className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
      />
      <div className="flex flex-wrap gap-2">
        {canAccept && (
          <Button onClick={() => void answer('accept')} disabled={busy !== null}>
            {t('accept')}
          </Button>
        )}
        <Button variant="outline" onClick={() => void answer('reject')} disabled={busy !== null}>
          {t('decline')}
        </Button>
      </div>
    </div>
  );
}

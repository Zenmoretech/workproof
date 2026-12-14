'use client';

import { Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';

/* ------------------------------------------------------------------------- */
/* Customer page: who can sign in to the customer portal                      */
/* ------------------------------------------------------------------------- */

export interface PortalAccount {
  id: string;
  email: string;
  name: string;
  status: 'INVITED' | 'ACTIVE' | 'DISABLED';
  lastSentAt: string;
  acceptedAt: string | null;
}

/** Invite customer contacts to the portal, send a link again, or turn access off. */
export function PortalAccessPanel({
  customerId,
  accounts: initial,
  canEdit,
}: {
  customerId: string;
  accounts: PortalAccount[];
  canEdit: boolean;
}) {
  const t = useTranslations('portal.access');
  const [accounts, setAccounts] = useState(initial);
  const [inviting, setInviting] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const { busy, formError, fieldErrors, run } = useApiForm();

  const upsert = (a: PortalAccount) =>
    setAccounts((list) =>
      list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a],
    );

  function onInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      upsert(
        await api.post<PortalAccount>(`/customers/${customerId}/portal-accounts`, {
          name: String(f.get('name') ?? '').trim(),
          email: String(f.get('email') ?? '').trim(),
        }),
      );
      setInviting(false);
    });
  }

  async function act(a: PortalAccount, action: 'resend' | 'disable') {
    setRowError(null);
    try {
      upsert(
        await api.post<PortalAccount>(
          `/customers/${customerId}/portal-accounts/${a.id}/${action}`,
          {},
        ),
      );
    } catch (err) {
      setRowError(err instanceof Error ? err.message : t('error'));
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-5 shadow-card"
      aria-label={t('title')}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t('title')}</h2>
        {canEdit && !inviting && (
          <Button size="sm" variant="outline" onClick={() => setInviting(true)}>
            {t('invite')}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      {rowError && <Alert tone="error" title={rowError} />}
      {inviting && (
        <Form onSubmit={onInvite} className="space-y-3 rounded-lg border p-4">
          {formError && <Alert tone="error" title={formError} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('name')} error={fieldErrors.name}>
              {(a) => (
                <Input
                  id={a.id}
                  name="name"
                  required
                  maxLength={120}
                  autoComplete="off"
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
            <Field label={t('email')} error={fieldErrors.email}>
              {(a) => (
                <Input
                  id={a.id}
                  name="email"
                  type="email"
                  required
                  autoComplete="off"
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy} aria-busy={busy}>
              {t('send')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setInviting(false)}>
              {t('cancel')}
            </Button>
          </div>
        </Form>
      )}
      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{a.name}</p>
                <p className="text-muted-foreground">
                  {a.email} · {t(`status.${a.status}`)}
                </p>
              </div>
              {canEdit && a.status === 'INVITED' && (
                <Button size="sm" variant="ghost" onClick={() => void act(a, 'resend')}>
                  {t('resend')}
                  <span className="sr-only"> {a.email}</span>
                </Button>
              )}
              {canEdit && a.status !== 'DISABLED' && (
                <Button size="sm" variant="ghost" onClick={() => void act(a, 'disable')}>
                  {t('disable')}
                  <span className="sr-only"> {a.email}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------- */
/* Customer requests page: reply, close or decline                            */
/* ------------------------------------------------------------------------- */

export function RequestReply({
  requestId,
  status,
  response,
}: {
  requestId: string;
  status: 'OPEN' | 'CLOSED' | 'DECLINED';
  response: string | null;
}) {
  const t = useTranslations('customerRequests');
  const id = useId();
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api.patch(`/customer-requests/${requestId}`, {
        status: f.get('status'),
        response: String(f.get('response') ?? '').trim() || null,
      });
      window.location.reload();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-2 border-t pt-3">
      {formError && <Alert tone="error" title={formError} />}
      <label htmlFor={`${id}-response`} className="text-sm font-medium">
        {t('reply')}
      </label>
      <textarea
        id={`${id}-response`}
        name="response"
        rows={2}
        maxLength={2000}
        defaultValue={response ?? ''}
        aria-invalid={!!fieldErrors.response}
        className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
      />
      {fieldErrors.response && <p className="text-sm text-destructive">{fieldErrors.response}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t('statusLabel')}>
          {(a) => (
            <Select id={a.id} name="status" defaultValue={status === 'OPEN' ? 'CLOSED' : status}>
              <option value="OPEN">{t('status.OPEN')}</option>
              <option value="CLOSED">{t('status.CLOSED')}</option>
              <option value="DECLINED">{t('status.DECLINED')}</option>
            </Select>
          )}
        </Field>
        <Button type="submit" size="sm" disabled={busy} aria-busy={busy}>
          {t('save')}
        </Button>
      </div>
    </Form>
  );
}

/* ------------------------------------------------------------------------- */
/* Team member page: time off                                                 */
/* ------------------------------------------------------------------------- */

export interface TimeOff {
  id: string;
  userId: string;
  startsOn: string;
  endsOn: string;
  reason: string | null;
}

/** Leave and other days off; scheduling this person then shows a clash (spec §6.5). */
export function TimeOffPanel({
  userId,
  entries: initial,
  canEdit,
}: {
  userId: string;
  entries: TimeOff[];
  canEdit: boolean;
}) {
  const t = useTranslations('team.timeOff');
  const [entries, setEntries] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void run(async () => {
      const row = await api.post<TimeOff>('/scheduling/time-off', {
        userId,
        startsOn: f.get('startsOn'),
        endsOn: f.get('endsOn'),
        reason: String(f.get('reason') ?? '').trim() || null,
      });
      setEntries((list) => [...list, row].sort((a, b) => a.startsOn.localeCompare(b.startsOn)));
      form.reset();
    });
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api.send('DELETE', `/scheduling/time-off/${id}`);
      setEntries((list) => list.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error'));
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-5 shadow-card"
      aria-label={t('title')}
    >
      <h2 className="text-base font-semibold">{t('title')}</h2>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      {error && <Alert tone="error" title={error} />}
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y">
          {entries.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="flex-1">
                {x.startsOn === x.endsOn ? x.startsOn : `${x.startsOn} – ${x.endsOn}`}
                {x.reason ? ` · ${x.reason}` : ''}
              </span>
              {canEdit && (
                <Button size="sm" variant="ghost" onClick={() => void remove(x.id)}>
                  <Trash2 aria-hidden className="size-4" />
                  <span className="sr-only">{t('remove', { from: x.startsOn, to: x.endsOn })}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <Form onSubmit={onAdd} className="space-y-3 border-t pt-3">
          {formError && <Alert tone="error" title={formError} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('from')} error={fieldErrors.startsOn}>
              {(a) => (
                <Input
                  id={a.id}
                  name="startsOn"
                  type="date"
                  required
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
            <Field label={t('to')} error={fieldErrors.endsOn}>
              {(a) => (
                <Input
                  id={a.id}
                  name="endsOn"
                  type="date"
                  required
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
            <Field label={t('reason')} error={fieldErrors.reason}>
              {(a) => (
                <Input
                  id={a.id}
                  name="reason"
                  maxLength={200}
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
          </div>
          <Button type="submit" size="sm" disabled={busy} aria-busy={busy}>
            {t('add')}
          </Button>
        </Form>
      )}
    </section>
  );
}

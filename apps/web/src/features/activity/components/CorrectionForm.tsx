'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { formatDateTime } from '@workproof/shared';
import { useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form, useHydrated } from '@/components/ui/form';
import { useApiForm } from '@/features/auth/use-api-form';
import { api } from '@/lib/api-client';
import type { ActivityEvent } from '../types';

/**
 * "Add a correction" on one log entry (spec §8). The entry is never edited: the
 * note is saved as a new record beside it, with the writer's name and the time.
 *
 * The saved correction shows straight away from the API's reply, as well as after
 * the page refreshes: a refresh can arrive late or out of order, and the person
 * must never be left wondering whether their correction was kept.
 */
export function CorrectionForm({
  eventId,
  timeZone,
  shownIds,
}: {
  eventId: string;
  timeZone: string;
  /** Corrections the server already rendered for this entry. */
  shownIds: string[];
}) {
  const locale = useLocale();
  const t = useTranslations('activity');
  const router = useRouter();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const { busy, formError, fieldErrors, run } = useApiForm();
  const fieldId = useId();
  const [saved, setSaved] = useState<ActivityEvent['corrections']>([]);
  // Once the refreshed page lists a correction, the server's copy is the one shown.
  const pending = saved.filter((c) => !shownIds.includes(c.id));

  const confirmed = pending.length > 0 && (
    <div role="status">
      {shownIds.length === 0 && (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
          {t('corrected')}
        </span>
      )}
      {pending.map((c) => (
        <p
          key={c.id}
          className="mt-1 border-l-2 border-amber-400 pl-2 text-xs text-amber-900 dark:text-amber-200"
        >
          {t('correctionBy', {
            name: c.actor?.name ?? t('formerMember'),
            when: formatDateTime(c.occurredAt, { locale, timeZone }),
            reason: c.reason ?? '',
          })}
        </p>
      ))}
    </div>
  );

  if (!open) {
    return (
      <>
        {confirmed}
        <Button
          variant="outline"
          className="mt-2 h-9"
          onClick={() => setOpen(true)}
          disabled={!hydrated}
        >
          {t('addCorrection')}
        </Button>
      </>
    );
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
    void run(async () => {
      const entry = await api.post<ActivityEvent>(`/activity/${eventId}/corrections`, { reason });
      setSaved(entry.corrections);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="mt-2 space-y-2 rounded-md border p-3">
      {formError && <Alert tone="error" title={formError} />}
      <label htmlFor={fieldId} className="block text-sm font-medium">
        {t('correctionLabel')}
      </label>
      <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">
        {t('correctionHint')}
      </p>
      <textarea
        id={fieldId}
        name="reason"
        required
        minLength={5}
        maxLength={1000}
        rows={3}
        aria-describedby={`${fieldId}-hint${fieldErrors.reason ? ` ${fieldId}-error` : ''}`}
        aria-invalid={!!fieldErrors.reason}
        className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {fieldErrors.reason && (
        <p id={`${fieldId}-error`} className="text-sm text-destructive">
          {fieldErrors.reason}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('saveCorrection')}
        </Button>
        <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

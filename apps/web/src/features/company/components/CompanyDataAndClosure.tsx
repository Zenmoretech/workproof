'use client';

import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { formatDate } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { useApiForm } from '@/features/auth/use-api-form';
import { api } from '@/lib/api-client';
import type { ClosureStatus } from '../types';

/**
 * Settings → Company, owners only: download everything the company holds, and
 * close the account (docs/legal/retention-schedule.md). The account stays usable
 * for 30 days after asking, then closes; its data is deleted 60 days later.
 */
export function CompanyDataAndClosure({
  closure,
  companyName,
  timeZone,
}: {
  closure: ClosureStatus;
  companyName: string;
  timeZone: string;
}) {
  const t = useTranslations('settingsCompany.closure');
  const locale = useLocale();
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [pending, setPending] = useState<{ confirmName: string; reason?: string } | null>(null);
  const day = (iso: string | null) => (iso ? formatDate(iso, { locale, timeZone }) : '');

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const reason = String(f.get('reason') ?? '').trim();
    setPending({ confirmName: String(f.get('confirmName') ?? ''), ...(reason ? { reason } : {}) });
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="company-export">
        <h2 id="company-export" className="text-lg font-semibold">
          {t('exportTitle')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('exportBody')}</p>
        {/* A plain link: the browser downloads the file with the session cookie. */}
        <a
          href="/api/v1/company/export"
          className="inline-flex h-touch items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
        >
          <Download aria-hidden className="size-4" />
          {t('exportButton')}
        </a>
      </section>

      <section className="space-y-3 border-t pt-6" aria-labelledby="company-close">
        <h2 id="company-close" className="text-lg font-semibold text-destructive">
          {t('title')}
        </h2>
        {formError && <Alert tone="error" title={formError} />}
        {closure.legalHold && <Alert tone="info" title={t('legalHold')} />}

        {closure.requested ? (
          <div className="space-y-3">
            <Alert tone="warning" title={t('pendingTitle', { date: day(closure.closesAt) })}>
              <p>
                {t('pendingBody', {
                  deleteDate: day(closure.deleteAfter),
                  name: closure.requestedBy ?? '',
                })}
              </p>
            </Alert>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.send('DELETE', '/company/closure');
                  router.refresh();
                })
              }
            >
              {t('cancel')}
            </Button>
          </div>
        ) : (
          <Form onSubmit={onSubmit} className="max-w-xl space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('body', {
                exportDays: closure.exportWindowDays,
                deleteDays: closure.deleteAfterClosedDays,
              })}
            </p>
            <Field label={t('confirmName', { name: companyName })} error={fieldErrors.confirmName}>
              {(a) => (
                <Input
                  id={a.id}
                  name="confirmName"
                  required
                  autoComplete="off"
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
            <Field label={t('reason')}>
              {(a) => <Input id={a.id} name="reason" maxLength={500} />}
            </Field>
            <Button type="submit" variant="destructive" disabled={busy}>
              {t('submit')}
            </Button>
          </Form>
        )}
      </section>

      <ConfirmDialog
        open={pending !== null}
        title={t('confirmTitle')}
        body={t('confirmBody', { exportDays: closure.exportWindowDays })}
        confirmLabel={t('submit')}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const input = pending;
          setPending(null);
          if (!input) return;
          void run(async () => {
            await api.post('/company/closure', input);
            router.refresh();
          });
        }}
      />
    </div>
  );
}

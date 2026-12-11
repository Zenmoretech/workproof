'use client';

import { ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';

export interface ApprovalView {
  id: string;
  approverType: 'SUPERVISOR' | 'CUSTOMER';
  approverName: string | null;
  approverEmail: string | null;
  status:
    'PENDING' | 'APPROVED' | 'REJECTED' | 'CLARIFICATION_REQUESTED' | 'CANCELLED' | 'OVERRIDDEN';
  comment: string | null;
  requestVersion: number;
  evidenceShown: number;
  linkSentAt: string | null;
  requestedAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  overrideReason: string | null;
}

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

/**
 * A job's approval requests, newest submission first (spec §6.8: actor, time,
 * decision, comment, version, evidence shown). Overrides are marked clearly.
 */
export function ApprovalPanel({
  jobId,
  approvals,
  timeZone,
  canRequest,
  canOverride,
  awaiting,
}: {
  jobId: string;
  approvals: ApprovalView[];
  timeZone: string;
  canRequest: boolean;
  canOverride: boolean;
  awaiting: boolean;
}) {
  const t = useTranslations('jobs.approvals');
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const when = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone,
        }).format(new Date(iso))
      : '';

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      window.location.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
      setBusy(false);
    }
  }

  const openCustomer = approvals.find(
    (a) =>
      a.approverType === 'CUSTOMER' &&
      (a.status === 'PENDING' || a.status === 'CLARIFICATION_REQUESTED'),
  );
  const open = approvals.filter(
    (a) => a.status === 'PENDING' || a.status === 'CLARIFICATION_REQUESTED',
  );

  return (
    <div className="space-y-4">
      {error && <Alert tone="error" title={error} />}
      {approvals.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ol className="space-y-2">
          {approvals.map((a) => (
            <li key={a.id} className="rounded-md border p-3 text-sm" data-testid="approval-request">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t(`type.${a.approverType}`)}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                  {t(`status.${a.status}`)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('version', { n: a.requestVersion })}
                </span>
              </div>
              {a.approverEmail && (
                <p className="text-muted-foreground">
                  {t('sentTo', { name: a.approverName ?? a.approverEmail, email: a.approverEmail })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {t('evidenceShown', { count: a.evidenceShown })}
              </p>
              {a.decidedAt && (
                <p>
                  {t('decided', { name: a.decidedByName ?? t('someone'), when: when(a.decidedAt) })}
                  {a.comment ? ` · “${a.comment}”` : ''}
                </p>
              )}
              {a.overrideReason && (
                <p className="mt-1 flex items-start gap-1 rounded bg-warning/15 p-2 font-medium">
                  <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {t('override', { reason: a.overrideReason })}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {awaiting && canRequest && openCustomer && (
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const email = String(f.get('email') ?? '').trim();
            const name = String(f.get('name') ?? '').trim();
            void run(() =>
              api.post(`/jobs/${jobId}/approvals`, {
                ...(email ? { email } : {}),
                ...(name ? { name } : {}),
              }),
            );
          }}
          className="grid gap-2 rounded-md border p-3 sm:grid-cols-3"
        >
          <p className="text-sm font-semibold sm:col-span-3">{t('sendLink')}</p>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('email')}</span>
            <input
              name="email"
              type="email"
              defaultValue={openCustomer.approverEmail ?? ''}
              className={control}
            />
          </label>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('name')}</span>
            <input name="name" defaultValue={openCustomer.approverName ?? ''} className={control} />
          </label>
          <div className="flex items-end">
            <Button type="submit" variant="outline" disabled={busy}>
              {t(openCustomer.linkSentAt ? 'resend' : 'send')}
            </Button>
          </div>
        </Form>
      )}

      {awaiting && canOverride && open.length > 0 && (
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const target = open.find((a) => a.id === f.get('approvalId'));
            if (!target) return;
            void run(() =>
              api.post(`/approvals/${target.id}/override`, {
                decision: f.get('decision'),
                reason: String(f.get('reason') ?? '').trim(),
                requestVersion: target.requestVersion,
              }),
            );
          }}
          className="grid gap-2 rounded-md border border-warning/50 p-3 sm:grid-cols-3"
        >
          <p className="text-sm font-semibold sm:col-span-3">{t('overrideTitle')}</p>
          <p className="text-xs text-muted-foreground sm:col-span-3">{t('overrideHint')}</p>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('instead')}</span>
            <select name="approvalId" className={control}>
              {open.map((a) => (
                <option key={a.id} value={a.id}>
                  {t(`type.${a.approverType}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('decision')}</span>
            <select name="decision" className={control}>
              <option value="approved">{t('approve')}</option>
              <option value="rejected">{t('reject')}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium sm:col-span-3">
            <span>{t('reason')}</span>
            <input name="reason" required minLength={3} className={control} />
          </label>
          <div>
            <Button type="submit" variant="outline" disabled={busy}>
              {t('overrideSubmit')}
            </Button>
          </div>
        </Form>
      )}
    </div>
  );
}

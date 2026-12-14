'use client';

import { CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';

interface Receipt {
  approvalId: string;
  jobNumber: string;
  title: string;
  decision: 'approved' | 'rejected' | 'clarification';
  comment: string | null;
  decidedAt: string;
}

/**
 * The customer's decision (spec §6.8): approve, say what needs fixing, or ask a
 * question. Through a one-time link (token), or signed in to the customer portal
 * (portalApprovalId), where the page reloads to show the recorded decision.
 */
export function CustomerApproval({
  token,
  portalApprovalId,
  requestVersion,
}: {
  token?: string;
  portalApprovalId?: string;
  requestVersion: number;
}) {
  const t = useTranslations('approve');
  const id = useId();
  const [decision, setDecision] = useState<'approved' | 'rejected' | 'clarification'>('approved');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  if (receipt) {
    return (
      <div
        role="status"
        className="space-y-2 rounded-xl border border-success/40 bg-success/10 p-4"
      >
        <p className="flex items-center gap-2 font-semibold">
          <CheckCircle2 aria-hidden className="size-5" />
          {t(`done.${receipt.decision}`)}
        </p>
        <p className="text-sm">
          {t('receipt', {
            job: `${receipt.jobNumber} ${receipt.title}`,
            when: new Date(receipt.decidedAt).toLocaleString(),
          })}
        </p>
        {receipt.comment && (
          <p className="text-sm">{t('yourComment', { comment: receipt.comment })}</p>
        )}
        <p className="text-xs text-muted-foreground">
          {t('reference', { id: receipt.approvalId })}
        </p>
      </div>
    );
  }

  return (
    <Form
      onSubmit={async (e) => {
        e.preventDefault();
        const comment = String(new FormData(e.currentTarget).get('comment') ?? '').trim() || null;
        setBusy(true);
        setError(null);
        try {
          if (portalApprovalId) {
            await api.post(`/portal/approvals/${portalApprovalId}/decision`, {
              decision,
              comment,
              requestVersion,
            });
            window.location.reload();
            return;
          }
          setReceipt(
            await api.post<Receipt>(`/approvals/link/${token}/decision`, {
              decision,
              comment,
              requestVersion,
            }),
          );
        } catch (err) {
          setError(err instanceof ApiError ? err.message : t('error'));
        } finally {
          setBusy(false);
        }
      }}
      className="space-y-4 rounded-xl border bg-card shadow-card p-4"
    >
      {error && <Alert tone="error" title={error} />}
      <fieldset className="space-y-2">
        <legend className="text-base font-semibold">{t('question')}</legend>
        {(['approved', 'rejected', 'clarification'] as const).map((d) => (
          <label
            key={d}
            className="flex min-h-touch items-center gap-3 rounded-md border p-3 text-sm"
          >
            <input
              type="radio"
              name="decision"
              value={d}
              checked={decision === d}
              onChange={() => setDecision(d)}
              className="size-5"
            />
            {t(`option.${d}`)}
          </label>
        ))}
      </fieldset>
      <div className="space-y-1">
        <label htmlFor={`${id}-comment`} className="text-sm font-medium">
          {decision === 'approved' ? t('commentOptional') : t('commentRequired')}
        </label>
        <textarea
          id={`${id}-comment`}
          name="comment"
          rows={3}
          maxLength={2000}
          required={decision !== 'approved'}
          minLength={decision === 'approved' ? undefined : 3}
          className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
        />
      </div>
      <Button type="submit" disabled={busy} aria-busy={busy}>
        {t('send')}
      </Button>
      {!portalApprovalId && <p className="text-xs text-muted-foreground">{t('oneTime')}</p>}
    </Form>
  );
}

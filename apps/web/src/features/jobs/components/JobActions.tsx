'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { JobStatus } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { useJob } from '../store';
import type { Job, OpenRequirement } from '../types';
import { useJobAction } from '../use-job-action';

/** Moves that must say why (spec §7), and those where a reason is optional. */
const NEEDS_REASON: JobStatus[] = ['CANCELLED', 'REWORK_REQUIRED'];
const MAY_GIVE_REASON: JobStatus[] = ['ON_HOLD'];

/** The button text for a move, which depends on where the job is coming from. */
export function moveLabelKey(from: JobStatus, to: JobStatus) {
  if (to === 'IN_PROGRESS') {
    if (from === 'ON_HOLD') return 'move.resume';
    if (from === 'REWORK_REQUIRED') return 'move.startRework';
    return 'move.start';
  }
  if (to === 'COMPLETED' && from === 'AWAITING_APPROVAL') return 'move.approve';
  return `move.${to}`;
}

/** A missing piece of work, in words. */
export function RequirementText({ r }: { r: OpenRequirement }) {
  const t = useTranslations('jobs.requirement');
  const m = r.meta ?? {};
  switch (r.issue) {
    case 'task_open':
      return <>{t('task', { title: m.title ?? '' })}</>;
    case 'checklist_item_open':
      return <>{t('checklist', { label: m.label ?? '' })}</>;
    case 'checklist_photo_missing':
      return <>{t('checklistPhoto', { label: m.label ?? '' })}</>;
    case 'evidence_missing':
      return (
        <>
          {t(m.visibility === 'customer' ? 'evidenceCustomer' : 'evidence', {
            needed: m.needed ?? 0,
            have: m.have ?? 0,
            type: m.type ?? '',
          })}
        </>
      );
    default:
      return <>{r.issue}</>;
  }
}

/**
 * The status buttons for this person (spec §7). The API decides which moves are
 * allowed; the page only shows those, and asks for a reason where one is needed.
 */
export function JobActions({
  job: initial,
  mode,
  userId,
  canOverride,
  only,
}: {
  job: Job;
  mode: 'staff' | 'company';
  userId: string;
  /** job.close: may submit even though required work is missing, with a reason. */
  canOverride: boolean;
  /** Show only these moves (e.g. approve / send back on the approval page). */
  only?: JobStatus[];
}) {
  const job = useJob(initial);
  const t = useTranslations('jobs');
  const tErr = useTranslations('errors');
  const hydrated = useHydrated();
  const { run, busy, error, queued } = useJobAction(job, mode, userId);
  const [pending, setPending] = useState<JobStatus | null>(null);
  const [reason, setReason] = useState('');
  const reasonId = useId();

  const moves = job.allowedTransitions.filter((s) => !only || only.includes(s));
  const blocked = error?.code === 'CONFLICT' && pending === 'SUBMITTED';
  const missing = blocked ? (error.details as OpenRequirement[]) : [];

  async function go(to: JobStatus, extra: { reason?: string; overrideReason?: string } = {}) {
    const res = await run(t(moveLabelKey(job.status, to)), 'POST', `/jobs/${job.id}/transitions`, {
      to,
      ...extra,
    });
    if (res.ok) {
      setPending(null);
      setReason('');
    }
  }

  function press(to: JobStatus) {
    if (NEEDS_REASON.includes(to) || MAY_GIVE_REASON.includes(to)) {
      setPending(to);
      return;
    }
    setPending(to);
    void go(to);
  }

  if (moves.length === 0 && !error) {
    return <p className="text-sm text-muted-foreground">{t('noMoves')}</p>;
  }

  const asking =
    pending && (NEEDS_REASON.includes(pending) || MAY_GIVE_REASON.includes(pending) || blocked);

  return (
    <div className="space-y-3">
      {queued && <Alert tone="info" title={t('queued')} />}
      {error && !blocked && <Alert tone="error" title={error.message || tErr('generic')} />}
      {blocked && (
        <div role="alert" className="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
          <p className="font-medium">{t('cannotSubmit')}</p>
          <ul className="mt-1 list-disc pl-5">
            {missing.map((r, i) => (
              <li key={i}>
                <RequirementText r={r} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {!asking && (
        <div className="flex flex-wrap gap-2">
          {moves.map((to) => (
            <Button
              key={to}
              variant={to === 'CANCELLED' || to === 'REWORK_REQUIRED' ? 'outline' : 'primary'}
              disabled={!hydrated || busy}
              aria-busy={busy && pending === to}
              onClick={() => press(to)}
            >
              {t(moveLabelKey(job.status, to))}
            </Button>
          ))}
        </div>
      )}

      {asking && pending && (
        <form
          className="space-y-2 rounded-xl border bg-card shadow-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const text = reason.trim();
            if (blocked) void go('SUBMITTED', { overrideReason: text });
            else void go(pending, text ? { reason: text } : {});
          }}
        >
          <label htmlFor={reasonId} className="block text-sm font-medium">
            {blocked
              ? t('overrideLabel')
              : NEEDS_REASON.includes(pending)
                ? t('reasonLabel')
                : t('reasonOptional')}
          </label>
          <textarea
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required={blocked || NEEDS_REASON.includes(pending)}
            minLength={3}
            maxLength={1000}
            rows={3}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
          {blocked && !canOverride && (
            <p className="text-sm text-muted-foreground">{t('askManager')}</p>
          )}
          <div className="flex gap-2">
            {(!blocked || canOverride) && (
              <Button type="submit" disabled={busy} aria-busy={busy}>
                {blocked ? t('overrideSubmit') : t(moveLabelKey(job.status, pending))}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setPending(null);
                setReason('');
              }}
            >
              {t('cancel')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

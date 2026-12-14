'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { DispatchSuggest } from '@/features/ai/components/DispatchSuggest';
import { ApiError } from '@/lib/api-client';
import { useJob } from '../store';
import { formatWhen } from '../time';
import type { Job, StaffLane } from '../types';
import { useJobAction } from '../use-job-action';
import { Panel } from './JobWorkPanels';
import { ScheduleWarningList } from './ScheduleWarningList';

/**
 * Who works on the job (spec §6.4): pick people, give a reason when anyone is
 * taken off, and confirm clashes with a reason (spec §6.5).
 */
export function PeoplePanel({
  job: initial,
  staff,
  canAssign,
  userId,
  timeZone,
  aiDispatch = false,
}: {
  job: Job;
  staff: StaffLane[];
  canAssign: boolean;
  userId: string;
  timeZone: string;
  /** Offer "suggest who" (spec §16). */
  aiDispatch?: boolean;
}) {
  const job = useJob(initial);
  const t = useTranslations('jobs.people');
  const locale = useLocale();
  const hydrated = useHydrated();
  const { run, busy, error } = useJobAction(job, 'company', userId);
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<string[]>(job.assignees.map((a) => a.userId));
  const [reason, setReason] = useState('');
  const reasonId = useId();

  const current = job.assignees.map((a) => a.userId);
  const removing = current.some((id) => !chosen.includes(id));
  const conflict = error instanceof ApiError && error.code === 'CONFLICT' ? error : null;
  const editable =
    canAssign &&
    !['SUBMITTED', 'AWAITING_APPROVAL', 'COMPLETED', 'CANCELLED', 'ARCHIVED'].includes(job.status);

  async function save() {
    const text = reason.trim();
    const res = await run('people', 'POST', `/jobs/${job.id}/assignments`, {
      userIds: chosen,
      ...(text && removing ? { reason: text } : {}),
      ...(text && conflict ? { overrideReason: text } : {}),
    });
    if (res.ok) {
      setEditing(false);
      setReason('');
    }
  }

  return (
    <Panel
      title={t('title')}
      action={
        editable && !editing ? (
          <Button
            variant="outline"
            className="h-9"
            disabled={!hydrated}
            onClick={() => setEditing(true)}
          >
            {t('change')}
          </Button>
        ) : undefined
      }
    >
      {!editing && (
        <ul className="space-y-1 text-sm">
          {job.assignees.length === 0 && <li className="text-muted-foreground">{t('nobody')}</li>}
          {job.assignees.map((a) => (
            <li key={a.userId} className="flex justify-between gap-2">
              <span>{a.name ?? t('formerMember')}</span>
              <span className="text-xs text-muted-foreground">
                {t(a.status === 'ACCEPTED' ? 'accepted' : 'assigned')} ·{' '}
                {formatWhen(a.assignedAt, locale, timeZone)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {error && !conflict && <Alert tone="error" title={error.message} />}
          {conflict && (
            <ScheduleWarningList
              details={conflict.details}
              timeZone={timeZone}
              names={new Map(staff.map((s) => [s.userId, s.name]))}
            />
          )}
          {aiDispatch && (
            <DispatchSuggest
              jobId={job.id}
              onPick={(userId) => setChosen((c) => (c.includes(userId) ? c : [...c, userId]))}
            />
          )}
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">{t('choose')}</legend>
            {staff.length === 0 && <p className="text-sm text-muted-foreground">{t('noStaff')}</p>}
            {staff.map((s) => (
              <label key={s.userId} className="flex min-h-touch items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={chosen.includes(s.userId)}
                  onChange={(e) =>
                    setChosen((c) =>
                      e.target.checked ? [...c, s.userId] : c.filter((x) => x !== s.userId),
                    )
                  }
                />
                <span>
                  {s.name}
                  <span className="text-muted-foreground">
                    {' '}
                    · {s.branch?.name ?? t('allBranches')} · {t('workload', { jobs: s.jobs })}
                  </span>
                  {s.skills && s.skills.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {s.skills.join(' · ')}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          {(removing || conflict) && (
            <div className="space-y-1">
              <label htmlFor={reasonId} className="text-sm font-medium">
                {conflict ? t('overrideLabel') : t('reasonLabel')}
              </label>
              <textarea
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                minLength={3}
                rows={2}
                className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
              />
            </div>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy}>
              {t('save')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setEditing(false);
                setChosen(current);
              }}
            >
              {t('cancel')}
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

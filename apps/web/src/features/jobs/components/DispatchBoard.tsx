'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import { formatTime, utcToZoned, zonedToUtc } from '../time';
import type { JobSummary, ScheduleWarnings, StaffLane } from '../types';
import { ScheduleWarningList } from './ScheduleWarningList';

const UNASSIGNED = 'unassigned';

interface Move {
  job: JobSummary;
  userId: string;
  day: string;
  start: string;
  end: string;
}

/**
 * Dispatch board (spec F7: /app/dispatch): one lane per person for a day.
 * Drag a job to a person, or use "Move" (keyboard friendly). Every move is
 * checked first; clashes and out-of-hours work are shown and need a reason,
 * and the manager confirms before anything changes.
 */
export function DispatchBoard({
  day,
  lanes,
  jobs,
  unscheduled,
  timeZone,
}: {
  day: string;
  lanes: StaffLane[];
  jobs: JobSummary[];
  unscheduled: JobSummary[];
  timeZone: string;
}) {
  const t = useTranslations('dispatch');
  const locale = useLocale();
  const hydrated = useHydrated();
  const [move, setMove] = useState<Move | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // Skill filter (spec §6.5): only people who can do this kind of work.
  const [skill, setSkill] = useState('');
  const skills = [...new Set(lanes.flatMap((l) => l.skills ?? []))].sort((a, b) =>
    a.localeCompare(b),
  );
  const names = new Map(lanes.map((l) => [l.userId, l.name]));

  const laneJobs = (userId: string) =>
    userId === UNASSIGNED
      ? [...jobs.filter((j) => j.assignees.length === 0), ...unscheduled]
      : jobs.filter((j) => j.assignees.some((a) => a.userId === userId));

  function open(job: JobSummary, userId?: string) {
    const start = job.scheduledStart
      ? utcToZoned(job.scheduledStart, timeZone)
      : { day, time: '09:00' };
    const end = job.scheduledEnd ? utcToZoned(job.scheduledEnd, timeZone) : { day, time: '11:00' };
    setMove({
      job,
      userId: userId ?? job.assignees[0]?.userId ?? '',
      day: start.day,
      start: start.time,
      end: end.time,
    });
  }

  function onDrop(e: DragEvent, userId: string) {
    e.preventDefault();
    setOver(null);
    const job = [...jobs, ...unscheduled].find(
      (j) => j.id === e.dataTransfer.getData('text/plain'),
    );
    if (job && userId !== UNASSIGNED) open(job, userId);
  }

  const shown = skill ? lanes.filter((l) => l.skills?.includes(skill)) : lanes;
  const allLanes = [{ userId: UNASSIGNED, name: t('unassigned') } as StaffLane, ...shown];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
        {skills.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">{t('skillFilter')}</span>
            <select
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              className="h-touch rounded-md border bg-background px-2 text-sm"
            >
              <option value="">{t('anySkill')}</option>
              {skills.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <ul className="space-y-2" aria-label={t('lanes')}>
        {allLanes.map((lane) => {
          const list = laneJobs(lane.userId);
          return (
            <li
              key={lane.userId}
              onDragOver={(e) => {
                if (lane.userId === UNASSIGNED) return;
                e.preventDefault();
                setOver(lane.userId);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => onDrop(e, lane.userId)}
              className={`rounded-lg border p-3 ${over === lane.userId ? 'border-primary bg-primary/5' : ''}`}
              data-testid="dispatch-lane"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {lane.name}
                  {(lane.skills ?? []).map((s) => (
                    <span
                      key={s}
                      className="ms-1.5 rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground"
                    >
                      {s}
                    </span>
                  ))}
                </h2>
                {lane.userId !== UNASSIGNED && (
                  <p className="text-xs text-muted-foreground">
                    {lane.branch?.name ?? t('allBranches')} ·{' '}
                    {t('load', {
                      jobs: lane.jobs,
                      hours: Math.round((lane.scheduledMinutes / 60) * 10) / 10,
                    })}
                  </p>
                )}
              </div>
              {list.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">{t('free')}</p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {list.map((j) => (
                    <li
                      key={j.id}
                      draggable={hydrated}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', j.id)}
                      className="w-56 cursor-grab rounded-md border bg-background p-2 text-xs shadow-sm"
                    >
                      <p className="font-medium">
                        {j.scheduledStart
                          ? `${formatTime(j.scheduledStart, locale, timeZone)}–${formatTime(j.scheduledEnd!, locale, timeZone)}`
                          : t('noTime')}{' '}
                        <Link
                          href={`/app/jobs/${j.id}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {j.number}
                        </Link>
                      </p>
                      <p className="truncate">{j.title}</p>
                      <p className="truncate text-muted-foreground">{j.customer.name}</p>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <JobStatusBadge status={j.status} />
                        <Button
                          variant="outline"
                          className="h-8 px-2 text-xs"
                          disabled={!hydrated}
                          onClick={() => open(j)}
                        >
                          {t('move')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {move && (
        <MoveDialog
          move={move}
          lanes={lanes}
          names={names}
          timeZone={timeZone}
          onClose={() => setMove(null)}
        />
      )}
    </div>
  );
}

function MoveDialog({
  move: initial,
  lanes,
  names,
  timeZone,
  onClose,
}: {
  move: Move;
  lanes: StaffLane[];
  names: Map<string, string>;
  timeZone: string;
  onClose: () => void;
}) {
  const t = useTranslations('dispatch');
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [m, setM] = useState(initial);
  const [warnings, setWarnings] = useState<ScheduleWarnings | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const start = zonedToUtc(m.day, `${m.start}:00`, timeZone);
  const end = zonedToUtc(m.day, `${m.end}:00`, timeZone);
  const valid = !!m.userId && end > start;
  const changingPerson =
    !m.job.assignees.some((a) => a.userId === m.userId) && m.job.assignees.length > 0;
  const needsReason =
    changingPerson ||
    (warnings &&
      (warnings.overlaps.length > 0 || warnings.outsideHours || !!warnings.onLeave?.length));

  // Check the move whenever it changes, before anything is saved.
  useEffect(() => {
    if (!valid) return;
    let live = true;
    api
      .post<ScheduleWarnings>('/scheduling/check', {
        jobId: m.job.id,
        userIds: [m.userId],
        scheduledStart: start.toISOString(),
        scheduledEnd: end.toISOString(),
      })
      .then((w) => live && setWarnings(w))
      .catch(() => live && setWarnings(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start/end derive from m
  }, [m, valid]);

  async function confirm() {
    setBusy(true);
    setError(null);
    const text = reason.trim();
    const hasWarnings =
      !!warnings &&
      (warnings.overlaps.length > 0 || warnings.outsideHours || !!warnings.onLeave?.length);
    try {
      if (!m.job.assignees.some((a) => a.userId === m.userId) || m.job.assignees.length !== 1) {
        await api.post(`/jobs/${m.job.id}/assignments`, {
          userIds: [m.userId],
          ...(changingPerson ? { reason: text } : {}),
          ...(hasWarnings ? { overrideReason: text } : {}),
        });
      }
      const timeChanged =
        start.toISOString() !== m.job.scheduledStart || end.toISOString() !== m.job.scheduledEnd;
      if (timeChanged) {
        await api.patch(`/jobs/${m.job.id}`, {
          scheduledStart: start.toISOString(),
          scheduledEnd: end.toISOString(),
          ...(hasWarnings ? { overrideReason: text } : {}),
        });
      }
      if (m.job.status === 'DRAFT') {
        await api.post(`/jobs/${m.job.id}/transitions`, { to: 'SCHEDULED' }).catch(() => undefined);
      }
      ref.current?.close();
      onClose();
      // A full reload: the board must show exactly what was saved, never a stale copy.
      window.location.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="w-[min(32rem,calc(100vw-2rem))] rounded-xl border bg-card shadow-card p-0 backdrop:bg-black/40"
    >
      <form
        method="dialog"
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {t('moveTitle', { job: `${m.job.number} ${m.job.title}` })}
        </h2>
        {error && <Alert tone="error" title={error} />}
        <div className="space-y-1">
          <label htmlFor={`${id}-person`} className="text-sm font-medium">
            {t('person')}
          </label>
          <select
            id={`${id}-person`}
            value={m.userId}
            onChange={(e) => setM({ ...m, userId: e.target.value })}
            className={control}
          >
            <option value="">{t('choose')}</option>
            {lanes.map((l) => (
              <option key={l.userId} value={l.userId}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <label htmlFor={`${id}-day`} className="text-sm font-medium">
              {t('day')}
            </label>
            <input
              id={`${id}-day`}
              type="date"
              value={m.day}
              onChange={(e) => setM({ ...m, day: e.target.value })}
              className={control}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-start`} className="text-sm font-medium">
              {t('start')}
            </label>
            <input
              id={`${id}-start`}
              type="time"
              value={m.start}
              onChange={(e) => setM({ ...m, start: e.target.value })}
              className={control}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-end`} className="text-sm font-medium">
              {t('end')}
            </label>
            <input
              id={`${id}-end`}
              type="time"
              value={m.end}
              onChange={(e) => setM({ ...m, end: e.target.value })}
              className={control}
            />
          </div>
        </div>
        {warnings && <ScheduleWarningList warnings={warnings} timeZone={timeZone} names={names} />}
        {warnings && !needsReason && (
          <p className="text-sm text-muted-foreground">{t('noClashes')}</p>
        )}
        {needsReason && (
          <div className="space-y-1">
            <label htmlFor={`${id}-reason`} className="text-sm font-medium">
              {t('reason')}
            </label>
            <textarea
              id={`${id}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={3}
              rows={2}
              className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
            />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              ref.current?.close();
              onClose();
            }}
          >
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            disabled={!valid || busy || (!!needsReason && reason.trim().length < 3)}
            aria-busy={busy}
          >
            {t('confirm')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

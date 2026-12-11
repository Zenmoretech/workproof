'use client';

import { MapPin, Navigation } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { JOB_PRIORITIES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError } from '@/lib/api-client';
import { useJob } from '../store';
import { formatTime, formatWhen, mapsLink, utcToZoned, zonedToUtc } from '../time';
import type { Job } from '../types';
import { useJobAction } from '../use-job-action';
import { RequirementText } from './JobActions';
import { Panel } from './JobWorkPanels';
import { ScheduleWarningList } from './ScheduleWarningList';

const EDITABLE = [
  'DRAFT',
  'SCHEDULED',
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'ON_HOLD',
  'REWORK_REQUIRED',
];

/** What the job is, where, when, and what is still missing (spec §5 job detail summary). */
export function JobOverview({
  job: initial,
  timeZone,
  canEdit,
  userId,
  mode,
  customerHref,
}: {
  job: Job;
  timeZone: string;
  canEdit: boolean;
  userId: string;
  mode: 'staff' | 'company';
  customerHref?: string;
}) {
  const job = useJob(initial);
  const t = useTranslations('jobs');
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const hydrated = useHydrated();

  const when =
    job.scheduledStart && job.scheduledEnd
      ? `${formatWhen(job.scheduledStart, locale, timeZone)} – ${formatTime(job.scheduledEnd, locale, timeZone)}`
      : t('unscheduled');

  return (
    <Panel
      title={t('overview')}
      action={
        canEdit && EDITABLE.includes(job.status) && !editing ? (
          <Button
            variant="outline"
            className="h-9"
            disabled={!hydrated}
            onClick={() => setEditing(true)}
          >
            {t('edit')}
          </Button>
        ) : undefined
      }
    >
      {editing ? (
        <EditJob
          job={job}
          timeZone={timeZone}
          userId={userId}
          mode={mode}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{t('customer')}</dt>
              <dd className="font-medium">
                {customerHref ? (
                  <Link href={customerHref} className="underline-offset-4 hover:underline">
                    {job.customer.name}
                  </Link>
                ) : (
                  job.customer.name
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('when')}</dt>
              <dd className="font-medium">{when}</dd>
            </div>
            {job.project && (
              <div>
                <dt className="text-muted-foreground">{t('project')}</dt>
                <dd className="font-medium">
                  {customerHref ? (
                    <Link
                      href={`/app/projects/${job.project.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {job.project.number} {job.project.name}
                    </Link>
                  ) : (
                    `${job.project.number} ${job.project.name}`
                  )}
                </dd>
              </div>
            )}
            {job.site && (
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">{t('site')}</dt>
                <dd>
                  <p className="flex items-start gap-1 font-medium">
                    <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {job.site.label} · {job.site.address}
                  </p>
                  {job.site.accessNotes && (
                    <p className="mt-1 text-muted-foreground">
                      {t('access', { notes: job.site.accessNotes })}
                    </p>
                  )}
                  <a
                    href={mapsLink(job.site)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex h-touch items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted"
                  >
                    <Navigation aria-hidden className="size-4" />
                    {t('directions')}
                  </a>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">{t('priorityLabel')}</dt>
              <dd className="font-medium">{t(`priority.${job.priority}`)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('jobType')}</dt>
              <dd className="font-medium">{job.jobType?.name ?? t('noType')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('approval')}</dt>
              <dd className="font-medium">{t(`approvalPolicy.${job.approvalPolicy}`)}</dd>
            </div>
            {job.estimatedMinutes && (
              <div>
                <dt className="text-muted-foreground">{t('estimate')}</dt>
                <dd className="font-medium">{t('minutes', { count: job.estimatedMinutes })}</dd>
              </div>
            )}
          </dl>
          {job.statusReason && (
            <Alert tone="warning" title={t('statusReason', { reason: job.statusReason })} />
          )}
          {job.instructions && (
            <div className="rounded-md bg-accent p-3 text-sm">
              <p className="font-medium">{t('instructions')}</p>
              <p className="whitespace-pre-wrap">{job.instructions}</p>
            </div>
          )}
          {job.description && <p className="whitespace-pre-wrap text-sm">{job.description}</p>}
          {job.materials && (
            <p className="text-sm">
              <span className="font-medium">{t('materials')}: </span>
              {job.materials}
            </p>
          )}
          {job.openRequirements.length > 0 &&
            ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'REWORK_REQUIRED'].includes(job.status) && (
              <div className="rounded-md border border-warning/50 p-3 text-sm">
                <p className="font-medium">{t('stillNeeded')}</p>
                <ul className="mt-1 list-disc pl-5">
                  {job.openRequirements.map((r, i) => (
                    <li key={i}>
                      <RequirementText r={r} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </>
      )}
    </Panel>
  );
}

function EditJob({
  job,
  timeZone,
  userId,
  mode,
  onDone,
}: {
  job: Job;
  timeZone: string;
  userId: string;
  mode: 'staff' | 'company';
  onDone: () => void;
}) {
  const t = useTranslations('jobs');
  const tf = useTranslations('jobs.form');
  const { run, busy, error } = useJobAction(job, mode, userId);
  const id = useId();
  const start = job.scheduledStart ? utcToZoned(job.scheduledStart, timeZone) : null;
  const end = job.scheduledEnd ? utcToZoned(job.scheduledEnd, timeZone) : null;
  // A stale copy (someone else saved first) is a CONFLICT too, but not a schedule clash.
  const stale =
    error instanceof ApiError && error.details?.some((d) => d.field === 'version') ? error : null;
  const conflict = error instanceof ApiError && error.code === 'CONFLICT' && !stale ? error : null;

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const text = (k: string) => {
          const v = String(f.get(k) ?? '').trim();
          return v === '' ? null : v;
        };
        const day = text('day');
        const from = text('start');
        const to = text('end');
        const body: Record<string, unknown> = {
          title: String(f.get('title') ?? '').trim(),
          priority: f.get('priority'),
          instructions: text('instructions'),
          materials: text('materials'),
          description: text('description'),
          // Refused if someone else changed the job since this page loaded.
          version: job.version,
        };
        if (day && from && to) {
          body.scheduledStart = zonedToUtc(day, `${from}:00`, timeZone).toISOString();
          body.scheduledEnd = zonedToUtc(day, `${to}:00`, timeZone).toISOString();
        }
        const reason = text('overrideReason');
        if (reason) body.overrideReason = reason;
        const res = await run(t('edit'), 'PATCH', `/jobs/${job.id}`, body);
        if (res.ok) onDone();
      }}
    >
      {error && !conflict && <Alert tone="error" title={error.message} />}
      {conflict && <ScheduleWarningList details={conflict.details} timeZone={timeZone} />}
      <div className="space-y-1">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {tf('title')}
        </label>
        <input
          id={`${id}-title`}
          name="title"
          defaultValue={job.title}
          required
          maxLength={200}
          className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor={`${id}-day`} className="text-sm font-medium">
            {tf('day')}
          </label>
          <input
            id={`${id}-day`}
            name="day"
            type="date"
            defaultValue={start?.day}
            className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-start`} className="text-sm font-medium">
            {tf('start')}
          </label>
          <input
            id={`${id}-start`}
            name="start"
            type="time"
            defaultValue={start?.time}
            className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-end`} className="text-sm font-medium">
            {tf('end')}
          </label>
          <input
            id={`${id}-end`}
            name="end"
            type="time"
            defaultValue={end?.time}
            className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-priority`} className="text-sm font-medium">
          {tf('priority')}
        </label>
        <select
          id={`${id}-priority`}
          name="priority"
          defaultValue={job.priority}
          className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
        >
          {JOB_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {t(`priority.${p}`)}
            </option>
          ))}
        </select>
      </div>
      {(['instructions', 'materials', 'description'] as const).map((k) => (
        <div key={k} className="space-y-1">
          <label htmlFor={`${id}-${k}`} className="text-sm font-medium">
            {tf(k)}
          </label>
          <textarea
            id={`${id}-${k}`}
            name={k}
            defaultValue={job[k] ?? ''}
            rows={2}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
        </div>
      ))}
      {conflict && (
        <div className="space-y-1">
          <label htmlFor={`${id}-override`} className="text-sm font-medium">
            {tf('overrideReason')}
          </label>
          <textarea
            id={`${id}-override`}
            name="overrideReason"
            required
            minLength={3}
            rows={2}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {tf('save')}
        </Button>
        <Button variant="outline" onClick={onDone}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

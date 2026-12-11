import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { Briefcase, Building2, Clock, UsersRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/shared/EmptyState';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { formatTime, formatWhen } from '../time';
import type { JobSummary } from '../types';

/** The colour of a job's phase (plan, do, check, done), shown as a rail on each row. */
const RAIL: Record<string, string> = {
  DRAFT: 'bg-sky-400',
  SCHEDULED: 'bg-sky-400',
  ASSIGNED: 'bg-sky-400',
  ACCEPTED: 'bg-primary',
  IN_PROGRESS: 'bg-primary',
  ON_HOLD: 'bg-warning',
  SUBMITTED: 'bg-warning',
  AWAITING_APPROVAL: 'bg-warning',
  REWORK_REQUIRED: 'bg-destructive',
  COMPLETED: 'bg-success',
  CANCELLED: 'bg-border',
  ARCHIVED: 'bg-border',
};

/** A list of jobs: number, title, customer, when, who and status (spec §5 jobs list). */
export function JobTable({
  jobs,
  timeZone,
  hrefBase = '/app/jobs',
  emptyTitle,
  emptyBody,
}: {
  jobs: JobSummary[];
  timeZone: string;
  hrefBase?: string;
  emptyTitle?: string;
  emptyBody?: string;
}) {
  const t = useTranslations('jobs');
  const locale = useLocale();
  if (jobs.length === 0) {
    return (
      <EmptyState
        icon={Briefcase}
        title={emptyTitle ?? t('emptyTitle')}
        body={emptyBody ?? t('emptyBody')}
      />
    );
  }
  return (
    <ul
      className="divide-y overflow-hidden rounded-2xl border bg-card shadow-card"
      aria-label={t('listLabel')}
    >
      {jobs.map((j) => (
        <li key={j.id}>
          <Link
            href={`${hrefBase}/${j.id}`}
            className="group relative flex flex-wrap items-center gap-x-4 gap-y-2 py-4 pl-6 pr-4 transition-colors hover:bg-accent/40"
          >
            <span
              aria-hidden
              className={cn('absolute inset-y-3 left-0 w-1 rounded-r-full', RAIL[j.status])}
            />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                  {j.number}
                </span>
                <span className="truncate font-semibold group-hover:text-primary">{j.title}</span>
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Building2 aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {j.customer.name}
                    {j.site ? ` · ${j.site.address}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock aria-hidden className="size-3.5 shrink-0" />
                  {j.scheduledStart && j.scheduledEnd
                    ? `${formatWhen(j.scheduledStart, locale, timeZone)} – ${formatTime(j.scheduledEnd, locale, timeZone)}`
                    : t('unscheduled')}
                </span>
                <span className="flex items-center gap-1.5">
                  <UsersRound aria-hidden className="size-3.5 shrink-0" />
                  {j.assignees.length
                    ? j.assignees.map((a) => a.name ?? t('formerMember')).join(', ')
                    : t('nobody')}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {j.priority === 'URGENT' || j.priority === 'HIGH' ? (
                <span className="rounded-full bg-warning/10 px-2.5 py-1 text-xs font-semibold text-[hsl(28_90%_26%)] ring-1 ring-inset ring-warning/30">
                  {t(`priority.${j.priority}`)}
                </span>
              ) : null}
              {j.overdue && (
                <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive ring-1 ring-inset ring-destructive/25">
                  {t('overdue')}
                </span>
              )}
              <JobStatusBadge status={j.status} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

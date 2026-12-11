import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import {
  addDays,
  formatDay,
  formatTime,
  todayIn,
  utcToZoned,
  zonedToUtc,
} from '@/features/jobs/time';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'My calendar' };

/** The staff member's own week (spec F8 Calendar): their assigned jobs, day by day. */
export default async function StaffCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('calendar');
  const locale = await getLocale();
  const tz = me.activeTenant.timezone;
  const { date } = await searchParams;
  const start = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayIn(tz);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const from = zonedToUtc(days[0]!, '00:00:00', tz).toISOString();
  const to = zonedToUtc(addDays(days[6]!, 1), '00:00:00', tz).toISOString();
  const jobs =
    (await serverGet<JobSummary[]>(`/jobs?mine=true&from=${from}&to=${to}&limit=100`)) ?? [];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t('myWeek')}</h1>
      <div className="flex gap-2">
        <Link
          href={`/staff/calendar?date=${addDays(start, -7)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
        >
          {t('previous')}
        </Link>
        <Link
          href={`/staff/calendar?date=${addDays(start, 7)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
        >
          {t('next')}
        </Link>
      </div>
      <ol className="space-y-3" aria-label={t('daysLabel')}>
        {days.map((d) => {
          const list = jobs.filter(
            (j) => j.scheduledStart && utcToZoned(j.scheduledStart, tz).day === d,
          );
          return (
            <li key={d} className="rounded-xl border bg-card shadow-card p-3">
              <h2 className="text-sm font-semibold">{formatDay(d, locale)}</h2>
              {list.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('nothing')}</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {list.map((j) => (
                    <li key={j.id}>
                      <Link
                        href={`/staff/jobs/${j.id}`}
                        className="flex items-center justify-between gap-2 rounded-md bg-muted/50 p-2 text-sm hover:bg-muted"
                      >
                        <span>
                          {formatTime(j.scheduledStart!, locale, tz)} · {j.number} {j.title}
                        </span>
                        <JobStatusBadge status={j.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

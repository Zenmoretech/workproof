import type { Metadata } from 'next';
import { Clock } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { EmptyState } from '@/components/shared/EmptyState';
import { addDays, formatDay, formatTime, mondayOf, todayIn } from '@/features/jobs/time';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'My time' };

interface TimeReport {
  from: string;
  to: string;
  timeZone: string;
  totalMinutes: number;
  days: {
    day: string;
    minutes: number;
    entries: {
      job: { id: string; number: string; title: string; customer: string };
      start: string;
      end: string;
      minutes: number;
      open: boolean;
    }[];
  }[];
}

/**
 * My time (spec §5 Staff PWA "Time"): how long I worked on each job, day by day,
 * worked out from the job's start, pause, resume and submit taps. Nothing extra
 * to clock in or out.
 */
export default async function StaffTimePage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('time');
  const locale = await getLocale();
  const tz = me.activeTenant.timezone;
  const { week } = await searchParams;
  const monday = mondayOf(week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : todayIn(tz));
  const sunday = addDays(monday, 6);
  const report = await serverGet<TimeReport>(`/time?from=${monday}&to=${sunday}`);
  const hours = (m: number) => t('duration', { hours: Math.floor(m / 60), minutes: m % 60 });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <nav aria-label={t('weeks')} className="flex flex-wrap items-center gap-2">
        <Link
          href={`/staff/time?week=${addDays(monday, -7)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm font-medium hover:bg-muted"
        >
          {t('previous')}
        </Link>
        <Link
          href="/staff/time"
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm font-medium hover:bg-muted"
        >
          {t('thisWeek')}
        </Link>
        <Link
          href={`/staff/time?week=${addDays(monday, 7)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm font-medium hover:bg-muted"
        >
          {t('next')}
        </Link>
      </nav>
      <section aria-label={t('weekTotal')} className="rounded-xl border bg-card shadow-card p-4">
        <p className="text-sm text-muted-foreground">
          {t('range', { from: formatDay(monday, locale), to: formatDay(sunday, locale) })}
        </p>
        <p className="text-2xl font-semibold tabular-nums" data-testid="time-total">
          {hours(report?.totalMinutes ?? 0)}
        </p>
      </section>
      {!report || report.days.length === 0 ? (
        <EmptyState icon={Clock} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="space-y-3">
          {report.days.map((d) => (
            <li key={d.day} className="rounded-xl border bg-card shadow-card">
              <div className="flex items-center justify-between border-b p-3">
                <h2 className="text-base font-semibold">{formatDay(d.day, locale)}</h2>
                <span className="text-sm font-medium tabular-nums">{hours(d.minutes)}</span>
              </div>
              <ul className="divide-y text-sm">
                {d.entries.map((e) => (
                  <li key={`${e.job.id}-${e.start}`} className="space-y-0.5 p-3">
                    <Link
                      href={`/staff/jobs/${e.job.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {e.job.number} {e.job.title}
                    </Link>
                    <p className="text-muted-foreground">
                      {e.job.customer} · {formatTime(e.start, locale, tz)} –{' '}
                      {e.open ? t('now') : formatTime(e.end, locale, tz)} · {hours(e.minutes)}
                    </p>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{t('note', { timeZone: tz })}</p>
    </div>
  );
}

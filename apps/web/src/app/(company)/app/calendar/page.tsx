import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { staffForDay } from '@/features/jobs/server';
import {
  addDays,
  formatDay,
  formatTime,
  mondayOf,
  todayIn,
  utcToZoned,
  zonedToUtc,
} from '@/features/jobs/time';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Calendar' };

type View = 'day' | 'week' | 'month';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar (spec F7: /app/calendar): day, week and month views, optionally for one person. */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; userId?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('calendar');
  const locale = await getLocale();
  const tz = me.activeTenant.timezone;
  const sp = await searchParams;
  const view: View = sp.view === 'day' || sp.view === 'month' ? sp.view : 'week';
  const date = sp.date && DAY.test(sp.date) ? sp.date : todayIn(tz);
  const userId = sp.userId && /^[0-9a-f-]{36}$/i.test(sp.userId) ? sp.userId : undefined;

  const first =
    view === 'day' ? date : view === 'week' ? mondayOf(date) : mondayOf(`${date.slice(0, 8)}01`);
  const count = view === 'day' ? 1 : view === 'week' ? 7 : 42;
  const days = Array.from({ length: count }, (_, i) => addDays(first, i));
  const from = zonedToUtc(days[0]!, '00:00:00', tz).toISOString();
  const to = zonedToUtc(addDays(days.at(-1)!, 1), '00:00:00', tz).toISOString();

  const [cal, staff] = await Promise.all([
    serverGet<{ jobs: JobSummary[]; unscheduled: JobSummary[] }>(
      `/scheduling/calendar?from=${from}&to=${to}${userId ? `&userId=${userId}` : ''}`,
    ),
    staffForDay(date, tz),
  ]);
  const jobs = cal?.jobs ?? [];
  const byDay = new Map<string, JobSummary[]>();
  for (const j of jobs) {
    const d = utcToZoned(j.scheduledStart!, tz).day;
    byDay.set(d, [...(byDay.get(d) ?? []), j]);
  }

  const step = view === 'day' ? 1 : view === 'week' ? 7 : 0;
  const prev = step ? addDays(date, -step) : addDays(`${date.slice(0, 8)}01`, -1);
  const next = step ? addDays(date, step) : addDays(`${date.slice(0, 8)}01`, 32);
  const href = (o: { view?: View; date?: string }) => {
    const q = new URLSearchParams({ view: o.view ?? view, date: o.date ?? date });
    if (userId) q.set('userId', userId);
    return `/app/calendar?${q}`;
  };
  const month = date.slice(0, 7);

  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <div className="flex flex-wrap items-end gap-3">
        <nav aria-label={t('views')} className="flex gap-1">
          {(['day', 'week', 'month'] as const).map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={v === view ? 'page' : undefined}
              className={cn(
                'inline-flex h-touch items-center rounded-md border px-3 text-sm font-medium',
                v === view ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
            >
              {t(v)}
            </Link>
          ))}
        </nav>
        <div className="flex gap-1">
          <Link
            href={href({ date: prev })}
            className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
          >
            {t('previous')}
          </Link>
          <Link
            href={href({ date: todayIn(tz) })}
            className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
          >
            {t('today')}
          </Link>
          <Link
            href={href({ date: next })}
            className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
          >
            {t('next')}
          </Link>
        </div>
        <form method="get" className="flex items-end gap-2">
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="date" value={date} />
          <label className="space-y-1 text-sm font-medium">
            <span>{t('person')}</span>
            <select
              name="userId"
              defaultValue={userId ?? ''}
              className="h-touch rounded-xl border border-input bg-card px-3 text-base"
            >
              <option value="">{t('everyone')}</option>
              {staff.map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline">
            {t('show')}
          </Button>
        </form>
      </div>

      <ol
        className={cn(
          'grid gap-2',
          view === 'week' && 'md:grid-cols-7',
          view === 'month' && 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7',
        )}
        aria-label={t('daysLabel')}
      >
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          const outside = view === 'month' && !d.startsWith(month);
          return (
            <li
              key={d}
              className={cn(
                'min-h-24 rounded-xl border bg-card shadow-card p-2',
                outside && 'opacity-50',
                d === todayIn(tz) && 'border-primary',
              )}
            >
              <h2 className="text-xs font-semibold">
                <Link href={href({ view: 'day', date: d })} className="hover:underline">
                  {formatDay(d, locale)}
                </Link>
              </h2>
              {list.length === 0 && view !== 'month' && (
                <p className="mt-1 text-xs text-muted-foreground">{t('nothing')}</p>
              )}
              <ul className="mt-1 space-y-1">
                {list.map((j) => (
                  <li key={j.id}>
                    <Link
                      href={`/app/jobs/${j.id}`}
                      className="block rounded-md bg-muted/60 p-2 text-xs hover:bg-muted"
                    >
                      <p className="font-medium">
                        {formatTime(j.scheduledStart!, locale, tz)} {j.number}
                      </p>
                      <p className="truncate">{j.title}</p>
                      {view !== 'month' && (
                        <>
                          <p className="truncate text-muted-foreground">
                            {j.assignees.map((a) => a.name).join(', ') || t('nobody')}
                          </p>
                          <div className="mt-1">
                            <JobStatusBadge status={j.status} />
                          </div>
                        </>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
      {(cal?.unscheduled.length ?? 0) > 0 && (
        <section
          className="rounded-xl border bg-card shadow-card p-4"
          aria-labelledby="unscheduled"
        >
          <h2 id="unscheduled" className="text-sm font-semibold">
            {t('unscheduled')}
          </h2>
          <ul className="mt-2 space-y-1 text-sm">
            {cal!.unscheduled.map((j) => (
              <li key={j.id}>
                <Link href={`/app/jobs/${j.id}`} className="underline-offset-4 hover:underline">
                  {j.number} {j.title} · {j.customer.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { DispatchBoard } from '@/features/jobs/components/DispatchBoard';
import { LiveChanges } from '@/features/jobs/components/LiveChanges';
import { staffForDay } from '@/features/jobs/server';
import { addDays, formatDay, todayIn, zonedToUtc } from '@/features/jobs/time';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Dispatch' };

/** Dispatch board (spec F7: /app/dispatch): staff lanes for one day. */
export default async function DispatchPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('dispatch');
  const locale = await getLocale();
  const tz = me.activeTenant.timezone;
  const { date } = await searchParams;
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayIn(tz);
  const from = zonedToUtc(day, '00:00:00', tz).toISOString();
  const to = zonedToUtc(addDays(day, 1), '00:00:00', tz).toISOString();
  const [cal, lanes] = await Promise.all([
    serverGet<{ jobs: JobSummary[]; unscheduled: JobSummary[] }>(
      `/scheduling/calendar?from=${from}&to=${to}`,
    ),
    staffForDay(day, tz),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/app/dispatch?date=${addDays(day, -1)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
        >
          {t('previous')}
        </Link>
        <p className="px-2 text-sm font-semibold">{formatDay(day, locale)}</p>
        <Link
          href={`/app/dispatch?date=${addDays(day, 1)}`}
          className="inline-flex h-touch items-center rounded-md border px-3 text-sm hover:bg-muted"
        >
          {t('next')}
        </Link>
      </div>
      <LiveChanges />
      <DispatchBoard
        key={day}
        day={day}
        lanes={lanes}
        jobs={cal?.jobs ?? []}
        unscheduled={cal?.unscheduled ?? []}
        timeZone={tz}
      />
    </div>
  );
}

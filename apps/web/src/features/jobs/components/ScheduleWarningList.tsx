'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ApiErrorDetail } from '@/lib/api-client';
import { formatTime } from '../time';
import type { ScheduleWarnings } from '../types';

/** Turns the API's clash details (409) into the same shape as a dry-run check. */
export function warningsFromDetails(details: ApiErrorDetail[]): ScheduleWarnings {
  return {
    overlaps: details
      .filter((d) => d.issue === 'schedule_overlap' && d.meta)
      .map((d) => d.meta as unknown as ScheduleWarnings['overlaps'][number]),
    outsideHours: details.some((d) => d.issue === 'outside_hours'),
  };
}

/** Clashes and out-of-hours warnings, in words (spec §6.5). */
export function ScheduleWarningList({
  details,
  warnings,
  timeZone,
  names,
}: {
  details?: ApiErrorDetail[];
  warnings?: ScheduleWarnings;
  timeZone: string;
  names?: Map<string, string>;
}) {
  const t = useTranslations('jobs.warnings');
  const locale = useLocale();
  const w = warnings ?? warningsFromDetails(details ?? []);
  if (w.overlaps.length === 0 && !w.outsideHours) return null;
  return (
    <div role="alert" className="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlert aria-hidden className="size-4" />
        {t('title')}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {w.overlaps.map((o) => (
          <li key={`${o.userId}-${o.jobId}`}>
            {t('overlap', {
              name: names?.get(o.userId) ?? t('someone'),
              job: `${o.jobNumber} ${o.title}`,
              from: formatTime(o.scheduledStart, locale, timeZone),
              to: formatTime(o.scheduledEnd, locale, timeZone),
            })}
          </li>
        ))}
        {w.outsideHours && <li>{t('outsideHours')}</li>}
      </ul>
    </div>
  );
}

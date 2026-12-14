import type { Metadata } from 'next';
import { Briefcase } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { formatWhen } from '@/features/jobs/time';
import type { PortalJob, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'My jobs' };

/** The customer's jobs: what is planned, in progress and done (spec §5). */
export default async function PortalJobsPage() {
  await requirePortal();
  const t = await getTranslations('portal.jobs');
  const locale = await getLocale();
  const [jobs, summary] = await Promise.all([
    serverGet<PortalJob[]>('/portal/jobs').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  const tz = summary?.timeZone ?? 'UTC';

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {jobs.length === 0 ? (
        <EmptyState icon={Briefcase} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <a
                  href={`/portal/jobs/${j.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {j.number} {j.title}
                </a>
                <p className="text-sm text-muted-foreground">
                  {[
                    j.site,
                    j.completedAt
                      ? t('completedOn', { when: formatWhen(j.completedAt, locale, tz) ?? '' })
                      : j.scheduledStart
                        ? formatWhen(j.scheduledStart, locale, tz)
                        : t('notScheduled'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <JobStatusBadge status={j.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

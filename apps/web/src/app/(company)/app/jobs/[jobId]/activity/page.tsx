import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActivityEntry } from '@/features/activity/components/ActivityEntry';
import { describeEvents } from '@/features/activity/describe';
import type { ActivityEvent } from '@/features/activity/types';
import { JobTabs } from '@/features/jobs/components/JobTabs';
import type { Job } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet, serverGetPage } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job activity' };

/** A job's full activity timeline (spec F4/F5: /app/jobs/[jobId]/activity), newest first. */
export default async function JobActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('jobs');
  const { jobId } = await params;
  const { cursor } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const job = await serverGet<Job>(`/jobs/${jobId}`);
  if (!job) notFound();
  const safeCursor = cursor && /^[A-Za-z0-9_-]{1,200}$/.test(cursor) ? cursor : undefined;
  const page = await serverGetPage<ActivityEvent>(
    `/jobs/${jobId}/activity?limit=50${safeCursor ? `&cursor=${safeCursor}` : ''}`,
  );
  const views = await describeEvents(page?.items ?? [], me.activeTenant.timezone);

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">
        {job.number} · {job.title}
      </h1>
      <JobTabs
        jobId={job.id}
        active="activity"
        evidenceCount={job.evidenceCount}
        showApproval={job.approvalPolicy !== 'NONE'}
      />
      {views.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noActivity')}</p>
      ) : (
        <ol
          className="divide-y rounded-xl border bg-card shadow-card"
          aria-label={t('tabs.activity')}
        >
          {views.map((v) => (
            <ActivityEntry key={v.id} view={v} className="p-4" />
          ))}
        </ol>
      )}
      <div className="flex gap-3">
        {safeCursor && (
          <Link
            href={`/app/jobs/${jobId}/activity`}
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {t('newest')}
          </Link>
        )}
        {page?.nextCursor && (
          <Link
            href={`/app/jobs/${jobId}/activity?cursor=${page.nextCursor}`}
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {t('older')}
          </Link>
        )}
      </div>
    </div>
  );
}

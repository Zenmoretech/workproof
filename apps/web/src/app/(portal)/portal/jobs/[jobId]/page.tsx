import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { formatWhen } from '@/features/jobs/time';
import { CustomerEvidence } from '@/features/portal/components/CustomerEvidence';
import type { PortalJobDetail, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job' };

/** One of the customer's jobs: when, where, what was done, and the proof shared with them. */
export default async function PortalJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  await requirePortal();
  const { jobId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const t = await getTranslations('portal.jobs');
  const ta = await getTranslations('jobs.approvals.status');
  const locale = await getLocale();
  const [job, summary] = await Promise.all([
    serverGet<PortalJobDetail>(`/portal/jobs/${jobId}`),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  if (!job) notFound();
  const tz = summary?.timeZone ?? 'UTC';
  const when = (iso: string | null) => formatWhen(iso, locale, tz);

  return (
    <div className="max-w-4xl space-y-5">
      <p>
        <a href="/portal/jobs" className="text-sm text-primary underline-offset-4 hover:underline">
          {t('back')}
        </a>
      </p>
      <PageHeader
        title={`${job.number} ${job.title}`}
        description={job.site ? `${job.site.label}, ${job.site.address}` : undefined}
        actions={<JobStatusBadge status={job.status} />}
      />

      <section className="grid gap-3 rounded-xl border bg-card p-5 text-sm shadow-card sm:grid-cols-3">
        <div>
          <p className="text-muted-foreground">{t('scheduled')}</p>
          <p className="font-medium">{when(job.scheduledStart) ?? t('notScheduled')}</p>
        </div>
        <div>
          <p className="text-muted-foreground">{t('started')}</p>
          <p className="font-medium">{when(job.startedAt) ?? '—'}</p>
        </div>
        <div>
          <p className="text-muted-foreground">{t('completed')}</p>
          <p className="font-medium">{when(job.completedAt) ?? '—'}</p>
        </div>
      </section>

      {job.description && (
        <section className="space-y-1 rounded-xl border bg-card p-5 shadow-card">
          <h2 className="text-base font-semibold">{t('about')}</h2>
          <p className="whitespace-pre-line text-sm">{job.description}</p>
        </section>
      )}

      {job.tasks.length > 0 && (
        <section className="space-y-2 rounded-xl border bg-card p-5 shadow-card">
          <h2 className="text-base font-semibold">{t('tasks')}</h2>
          <ul className="space-y-1 text-sm">
            {job.tasks.map((task, i) => (
              <li key={i} className="flex items-center gap-2">
                <span aria-hidden>{task.status === 'DONE' ? '✓' : '○'}</span>
                <span>{task.title}</span>
                <span className="sr-only">
                  {task.status === 'DONE' ? t('taskDone') : t('taskOpen')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {job.approvals.length > 0 && (
        <section className="space-y-2 rounded-xl border bg-card p-5 shadow-card">
          <h2 className="text-base font-semibold">{t('approvals')}</h2>
          <ul className="space-y-1 text-sm">
            {job.approvals.map((a) => (
              <li key={a.id}>
                <a
                  href={`/portal/approvals/${a.id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {when(a.requestedAt)} · {ta.has(a.status) ? ta(a.status) : a.status}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-base font-semibold">{t('proof')}</h2>
        <CustomerEvidence evidence={job.evidence} />
      </section>
    </div>
  );
}

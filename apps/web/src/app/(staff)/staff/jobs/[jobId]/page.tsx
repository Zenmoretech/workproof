import { Camera, ListChecks } from 'lucide-react';
import { JobProgress } from '@/features/jobs/components/JobProgress';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import { JobActions } from '@/features/jobs/components/JobActions';
import {
  LiveJobPeople,
  LiveJobStatus,
  LiveNextAction,
} from '@/features/jobs/components/JobHeaderFacts';
import { ExtraFieldsPanel } from '@/features/custom-fields/components/ExtraFieldsPanel';
import { JobOverview } from '@/features/jobs/components/JobOverview';
import { CommentsPanel, Panel, TasksPanel } from '@/features/jobs/components/JobWorkPanels';
import { WORKING_STATUSES } from '@/features/jobs/rules';
import { jobPageData } from '@/features/jobs/server';
import { requireSession } from '@/lib/require-session';

export const metadata: Metadata = { title: 'Job' };

/**
 * A job in the staff app (spec F8): instructions, customer and site with a
 * directions link, accept / start / pause / resume / submit, tasks, checklist,
 * evidence and "report a problem". Every change works offline (it waits on the
 * phone and is sent when the signal returns).
 */
export default async function StaffJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('jobs');
  const { jobId } = await params;
  const perms = me.membership?.permissions ?? [];
  const data = await jobPageData(jobId, perms, me.activeTenant.timezone);
  if (!data) notFound();
  const { job, events, comments, checklist, customFields } = data;
  const working = job.isAssignee && WORKING_STATUSES.includes(job.status);

  return (
    <RecordDetail
      kind="job"
      id={job.id}
      title={`${job.number} · ${job.title}`}
      labels={{ owner: t('people.title') }}
      status={<LiveJobStatus job={job} />}
      owner={<LiveJobPeople job={job} />}
      nextAction={<LiveNextAction job={job} />}
      events={events}
      stacked
    >
      <div className="space-y-4">
        <JobProgress job={job} />
        <Panel title={t('actions')}>
          <JobActions
            job={job}
            mode="staff"
            userId={me.user.id}
            canOverride={perms.includes('job.close')}
          />
        </Panel>
        {working && (
          <div className="grid grid-cols-2 gap-3">
            {checklist.template && (
              <Link
                href={`/staff/jobs/${job.id}/checklist`}
                className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border bg-card shadow-card p-3 text-sm font-medium hover:bg-muted"
              >
                <ListChecks aria-hidden className="size-5 text-primary" />
                {t('checklistProgress', {
                  answered: job.checklist?.answered ?? 0,
                  total: job.checklist?.total ?? 0,
                })}
              </Link>
            )}
            {perms.includes('evidence.upload') && (
              <Link
                href={`/staff/jobs/${job.id}/capture`}
                className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border bg-card shadow-card p-3 text-sm font-medium hover:bg-muted"
              >
                <Camera aria-hidden className="size-5 text-primary" />
                {t('addEvidence', { count: job.evidenceCount })}
              </Link>
            )}
          </div>
        )}
        <JobOverview
          job={job}
          timeZone={me.activeTenant.timezone}
          canEdit={false}
          userId={me.user.id}
          mode="staff"
        />
        <ExtraFieldsPanel
          fields={customFields}
          values={job.customFields ?? {}}
          canEdit={false}
          path={`/jobs/${job.id}`}
        />
        <TasksPanel
          job={job}
          mode="staff"
          userId={me.user.id}
          canUpdate={perms.includes('job.update')}
        />
        <CommentsPanel
          job={job}
          comments={comments}
          mode="staff"
          userId={me.user.id}
          timeZone={me.activeTenant.timezone}
        />
      </div>
    </RecordDetail>
  );
}

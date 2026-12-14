import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import { ChecklistForm } from '@/features/jobs/components/ChecklistForm';
import { CopyJobButton } from '@/features/jobs/components/CopyJobButton';
import { JobActions } from '@/features/jobs/components/JobActions';
import { LiveChanges } from '@/features/jobs/components/LiveChanges';
import {
  LiveJobPeople,
  LiveJobStatus,
  LiveNextAction,
} from '@/features/jobs/components/JobHeaderFacts';
import { ExtraFieldsPanel } from '@/features/custom-fields/components/ExtraFieldsPanel';
import { JobOverview } from '@/features/jobs/components/JobOverview';
import { JobProgress } from '@/features/jobs/components/JobProgress';
import { JobTabs } from '@/features/jobs/components/JobTabs';
import { CommentsPanel, Panel, TasksPanel } from '@/features/jobs/components/JobWorkPanels';
import { canRecordWork } from '@/features/jobs/rules';
import { PeoplePanel } from '@/features/jobs/components/PeoplePanel';
import { aiFeatures } from '@/features/ai/server';
import { jobPageData } from '@/features/jobs/server';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job' };

/** One job (spec F5: /app/jobs/[jobId]): summary, actions, people, tasks, checklist, comments, timeline. */
export default async function JobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('jobs');
  const { jobId } = await params;
  const perms = me.membership?.permissions ?? [];
  const timeZone = me.activeTenant.timezone;

  // Job numbers work in the address too: /app/jobs/J-1001 opens that job.
  if (/^J-\d{1,10}$/i.test(jobId)) {
    const found = await serverGet<JobSummary[]>(`/jobs?q=${encodeURIComponent(jobId)}&limit=1`);
    if (found?.[0]) redirect(`/app/jobs/${found[0].id}`);
    notFound();
  }

  const [data, ai] = await Promise.all([jobPageData(jobId, perms, timeZone), aiFeatures()]);
  if (!data) notFound();
  const { job, events, comments, checklist, staff, customFields } = data;
  const canUpdate = perms.includes('job.update');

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
      fullLogHref={`/app/jobs/${job.id}/activity`}
    >
      <div className="space-y-4">
        <LiveChanges jobId={job.id} />
        <JobProgress job={job} />
        <JobTabs
          jobId={job.id}
          active="details"
          evidenceCount={job.evidenceCount}
          showApproval={job.approvalPolicy !== 'NONE'}
        />
        <Panel title={t('actions')}>
          <JobActions
            job={job}
            mode="company"
            userId={me.user.id}
            canOverride={perms.includes('job.close')}
          />
          {perms.includes('job.create') && (
            <div className="mt-4 border-t pt-4">
              <CopyJobButton jobId={job.id} />
            </div>
          )}
        </Panel>
        <JobOverview
          job={job}
          timeZone={timeZone}
          canEdit={canUpdate}
          userId={me.user.id}
          mode="company"
          customerHref={
            perms.includes('customer.read') ? `/app/customers/${job.customer.id}` : undefined
          }
        />
        <ExtraFieldsPanel
          fields={customFields}
          values={job.customFields ?? {}}
          canEdit={
            canUpdate &&
            [
              'DRAFT',
              'SCHEDULED',
              'ASSIGNED',
              'ACCEPTED',
              'IN_PROGRESS',
              'ON_HOLD',
              'REWORK_REQUIRED',
            ].includes(job.status)
          }
          path={`/jobs/${job.id}`}
          version={job.version}
        />
        <PeoplePanel
          job={job}
          staff={staff}
          canAssign={perms.includes('job.assign')}
          userId={me.user.id}
          timeZone={timeZone}
          aiDispatch={ai.has('dispatch') && perms.includes('job.assign')}
        />
        <TasksPanel job={job} mode="company" userId={me.user.id} canUpdate={canUpdate} />
        <Panel title={t('checklist.title')}>
          <ChecklistForm
            job={job}
            checklist={checklist}
            mode="company"
            userId={me.user.id}
            editable={canRecordWork(job, canUpdate)}
          />
        </Panel>
        <CommentsPanel
          job={job}
          comments={comments}
          mode="company"
          userId={me.user.id}
          timeZone={timeZone}
        />
      </div>
    </RecordDetail>
  );
}

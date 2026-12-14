import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { EvidenceCapture } from '@/features/evidence/components/EvidenceCapture';
import { aiFeatures } from '@/features/ai/server';
import { EvidenceGallery } from '@/features/evidence/components/EvidenceGallery';
import { JobTabs } from '@/features/jobs/components/JobTabs';
import { Panel } from '@/features/jobs/components/JobWorkPanels';
import { EDITABLE_STATUSES, WORKING_STATUSES } from '@/features/jobs/rules';
import type { Evidence, Job } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job evidence' };

/** A job's evidence (spec F10: /app/jobs/[jobId]/evidence). */
export default async function JobEvidencePage({ params }: { params: Promise<{ jobId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('evidence');
  const { jobId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const job = await serverGet<Job>(`/jobs/${jobId}`);
  if (!job) notFound();
  const perms = me.membership?.permissions ?? [];
  const evidence = perms.includes('evidence.read')
    ? ((await serverGet<Evidence[]>(`/jobs/${jobId}/evidence`)) ?? [])
    : [];
  const canUpload =
    perms.includes('evidence.upload') &&
    ((perms.includes('job.update') && EDITABLE_STATUSES.includes(job.status)) ||
      (job.isAssignee && WORKING_STATUSES.includes(job.status)));

  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">
        {job.number} · {job.title}
      </h1>
      <JobTabs
        jobId={job.id}
        active="evidence"
        evidenceCount={job.evidenceCount}
        showApproval={job.approvalPolicy !== 'NONE'}
      />
      <p className="text-sm text-muted-foreground">{t('trustNote')}</p>
      {canUpload && (
        <Panel title={t('capture.title')}>
          <EvidenceCapture
            job={job}
            userId={me.user.id}
            canChooseVisibility={perms.includes('job.update')}
          />
        </Panel>
      )}
      <EvidenceGallery
        jobId={job.id}
        evidence={evidence}
        timeZone={me.activeTenant.timezone}
        canChangeVisibility={perms.includes('job.update')}
        canRequestDeletion={perms.includes('evidence.delete_request')}
        canDecideDeletion={perms.includes('job.close')}
        aiPhotoCheck={
          (perms.includes('approval.review') || perms.includes('job.close')) &&
          (await aiFeatures()).has('photo_check')
        }
      />
    </div>
  );
}

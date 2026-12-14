import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { aiFeatures } from '@/features/ai/server';
import { NewJobForm } from '@/features/jobs/components/NewJobForm';
import { jobFormData } from '@/features/jobs/server';
import { requireSession } from '@/lib/require-session';

export const metadata: Metadata = { title: 'New job' };

/** Create a job (spec F5: /app/jobs/new). */
export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string; projectId?: string }>;
}) {
  const me = await requireSession();
  const perms = me.membership?.permissions ?? [];
  if (!perms.includes('job.create')) redirect('/app/jobs');
  const t = await getTranslations('jobs.form');
  const { customerId, projectId } = await searchParams;
  const [data, ai] = await Promise.all([
    jobFormData(perms, me.activeTenant.timezone),
    aiFeatures(),
  ]);

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={t('pageTitle')} description={t('pageDescription')} />
      <NewJobForm
        {...data}
        timeZone={me.activeTenant.timezone}
        canAssign={perms.includes('job.assign')}
        defaultCustomerId={
          customerId && /^[0-9a-f-]{36}$/i.test(customerId) ? customerId : undefined
        }
        defaultProjectId={projectId && /^[0-9a-f-]{36}$/i.test(projectId) ? projectId : undefined}
        doneBase="/app/jobs"
        aiDraft={ai.has('job_draft')}
      />
    </div>
  );
}

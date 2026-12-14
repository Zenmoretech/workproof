import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { aiFeatures } from '@/features/ai/server';
import { NewJobForm } from '@/features/jobs/components/NewJobForm';
import { jobFormData } from '@/features/jobs/server';
import { requireSession } from '@/lib/require-session';

export const metadata: Metadata = { title: 'New job' };

/** Create a job from the staff app (for people allowed to create jobs). */
export default async function StaffNewJobPage() {
  const me = await requireSession();
  const t = await getTranslations('jobs.form');
  const perms = me.membership?.permissions ?? [];
  if (!perms.includes('job.create')) {
    return (
      <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
        {t('notAllowed')}
      </p>
    );
  }
  const [data, ai] = await Promise.all([
    jobFormData(perms, me.activeTenant.timezone),
    aiFeatures(),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t('pageTitle')}</h1>
      <NewJobForm
        {...data}
        timeZone={me.activeTenant.timezone}
        canAssign={perms.includes('job.assign')}
        doneBase="/staff/jobs"
        aiDraft={ai.has('job_draft')}
      />
    </div>
  );
}

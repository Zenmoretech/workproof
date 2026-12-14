import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { Company } from '@/features/company/types';
import { JobTypesManager } from '@/features/jobs/components/JobSetupManagers';
import { StarterTemplates, type Starter } from '@/features/jobs/components/StarterTemplates';
import type { ChecklistTemplate, JobType } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Job types' };

/** Settings > Job types (spec F6: /app/settings/job-types). */
export default async function JobTypesPage() {
  const me = await requireSession();
  const t = await getTranslations('jobSetup.types');
  const canManage = me.membership?.permissions.includes('checklist.manage') ?? false;
  const [jobTypes, checklists, starters, company] = await Promise.all([
    serverGet<JobType[]>('/job-types?includeInactive=true').then((x) => x ?? []),
    serverGet<ChecklistTemplate[]>('/checklists').then((x) => x ?? []),
    canManage
      ? serverGet<Starter[]>('/job-types/starters').then((x) => x ?? [])
      : Promise.resolve([] as Starter[]),
    canManage ? serverGet<Company>('/company') : Promise.resolve(null),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('pageDescription')}</p>
      </div>
      <JobTypesManager jobTypes={jobTypes} checklists={checklists} canManage={canManage} />
      {canManage && starters.some((s) => !s.added) && (
        <StarterTemplates
          starters={starters}
          businessCategory={company?.businessCategory ?? null}
        />
      )}
    </div>
  );
}

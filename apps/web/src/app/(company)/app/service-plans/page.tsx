import type { Metadata } from 'next';
import { Repeat } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ServicePlanForm } from '@/features/jobs/components/ServicePlanForm';
import { staffForDay } from '@/features/jobs/server';
import { formatDay, todayIn } from '@/features/jobs/time';
import { PlanRule, type ServicePlan } from '@/features/jobs/service-plans';
import type { JobType } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Service plans' };

/** Service plans (Release 1.1): repeating visits, made two weeks ahead as normal jobs. */
export default async function ServicePlansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('servicePlans');
  const locale = await getLocale();
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];
  const tz = me.activeTenant.timezone;
  const creating = sp.new !== undefined;

  const [plans, form] = await Promise.all([
    serverGet<ServicePlan[]>('/recurring-jobs').then((x) => x ?? []),
    creating
      ? Promise.all([
          serverGet<{ id: string; name: string }[]>('/customers?limit=100').then((x) => x ?? []),
          serverGet<JobType[]>('/job-types').then((x) => x ?? []),
          perms.includes('job.assign') ? staffForDay(todayIn(tz), tz) : Promise.resolve([]),
        ])
      : Promise.resolve(null),
  ]);

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          !creating ? (
            <a
              href="/app/service-plans?new"
              className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t('new')}
            </a>
          ) : undefined
        }
      />
      {form && (
        <ServicePlanForm
          customers={form[0]}
          jobTypes={form[1].filter((j) => j.status === 'ACTIVE')}
          staff={form[2]}
          today={todayIn(tz)}
        />
      )}
      {plans.length === 0 ? (
        <EmptyState icon={Repeat} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {plans.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <Link
                  href={`/app/service-plans/${p.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {p.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {p.customer.name} · <PlanRule plan={p} />
                </p>
              </div>
              <p className="text-sm">
                {p.active ? (
                  p.nextVisits[0] ? (
                    t('nextVisit', { day: formatDay(p.nextVisits[0], locale) })
                  ) : (
                    t('noMoreVisits')
                  )
                ) : (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t('paused')}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

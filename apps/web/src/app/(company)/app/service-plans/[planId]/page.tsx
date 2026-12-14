import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { JobStatus } from '@workproof/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { ServicePlanToggle } from '@/features/jobs/components/ServicePlanForm';
import { formatDay, utcToZoned } from '@/features/jobs/time';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';
import { PlanRule, type ServicePlan } from '@/features/jobs/service-plans';

export const metadata: Metadata = { title: 'Service plan' };

type PlanDetail = ServicePlan & {
  visits: {
    id: string;
    number: string;
    title: string;
    status: JobStatus;
    scheduledStart: string | null;
  }[];
};

/** One service plan: its rule, the next visit days and the visits already made. */
export default async function ServicePlanPage({ params }: { params: Promise<{ planId: string }> }) {
  const me = await requireSession();
  const { planId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(planId)) notFound();
  const plan = await serverGet<PlanDetail>(`/recurring-jobs/${planId}`);
  if (!plan) notFound();
  const t = await getTranslations('servicePlans');
  const locale = await getLocale();

  return (
    <div className="max-w-4xl space-y-4">
      <a
        href="/app/service-plans"
        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        {t('back')}
      </a>
      <PageHeader
        title={plan.title}
        description={`${plan.customer.name}${plan.site ? ` · ${plan.site.label}` : ''}`}
        actions={<ServicePlanToggle planId={plan.id} active={plan.active} version={plan.version} />}
      />
      <section className="grid gap-4 rounded-xl border bg-card p-5 shadow-card sm:grid-cols-2">
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">{t('repeats')}</h2>
          <p>
            <PlanRule plan={plan} />
          </p>
          <p className="text-sm text-muted-foreground">
            {t('lasts', { minutes: plan.durationMinutes })}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">{t('period')}</h2>
          <p>
            {plan.endsOn
              ? t('fromTo', {
                  from: formatDay(plan.startsOn, locale),
                  to: formatDay(plan.endsOn, locale),
                })
              : t('fromOn', { from: formatDay(plan.startsOn, locale) })}
          </p>
          {!plan.active && <p className="text-sm font-medium">{t('paused')}</p>}
        </div>
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">{t('people')}</h2>
          <p>
            {plan.assignees.length
              ? plan.assignees.map((a) => a.name ?? '?').join(', ')
              : t('nobody')}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">{t('nextVisits')}</h2>
          <p>
            {plan.nextVisits.length
              ? plan.nextVisits.map((d) => formatDay(d, locale)).join(' · ')
              : t('noMoreVisits')}
          </p>
        </div>
        {plan.tasks.length > 0 && (
          <div className="sm:col-span-2">
            <h2 className="text-sm font-medium text-muted-foreground">{t('tasks')}</h2>
            <ul className="list-inside list-disc text-sm">
              {plan.tasks.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section aria-labelledby="visits-heading" className="space-y-2">
        <h2 id="visits-heading" className="text-base font-semibold">
          {t('visits')}
        </h2>
        {plan.visits.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noVisits')}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card shadow-card">
            {plan.visits.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Link
                  href={`/app/jobs/${v.id}`}
                  className="text-sm font-medium underline-offset-4 hover:underline"
                >
                  {v.number} ·{' '}
                  {v.scheduledStart
                    ? formatDay(utcToZoned(v.scheduledStart, me.activeTenant.timezone).day, locale)
                    : ''}
                </Link>
                <JobStatusBadge status={v.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

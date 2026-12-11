import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import type { ActivityEvent } from '@/features/activity/types';
import { formatWhen } from '@/features/jobs/time';
import { ProjectForm, type Project } from '@/features/projects/components/ProjectForm';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Project' };

type ProjectDetail = Project & {
  jobs: {
    id: string;
    number: string;
    title: string;
    status: string;
    scheduledStart: string | null;
  }[];
  finance: {
    invoiced: string;
    collected: string;
    expenses: string;
    margin: string;
    budgetLeft: string | null;
  } | null;
};

/** One project: its jobs, dates, status and money against the budget. */
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const me = await requireSession();
  const t = await getTranslations('projects');
  const ts = await getTranslations('projects.status');
  const locale = await getLocale();
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const perms = me.membership?.permissions ?? [];
  const [project, events] = await Promise.all([
    serverGet<ProjectDetail>(`/projects/${projectId}`),
    perms.includes('audit.read') && me.membership?.branchId === null
      ? serverGet<ActivityEvent[]>(`/activity?entityType=project&entityId=${projectId}&limit=15`)
      : Promise.resolve(null),
  ]);
  if (!project) notFound();
  const tz = me.activeTenant.timezone;
  const money = (v: string) => `${v} ${project.currency}`;

  return (
    <RecordDetail
      kind="project"
      id={project.id}
      title={`${project.number} · ${project.name}`}
      labels={{ owner: t('customer'), nextAction: t('dates') }}
      status={
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
          {ts(project.status)}
        </span>
      }
      owner={
        <Link
          href={`/app/customers/${project.customer.id}`}
          className="underline-offset-4 hover:underline"
        >
          {project.customer.name}
        </Link>
      }
      nextAction={
        project.startDate ? `${project.startDate} – ${project.endDate ?? t('open')}` : undefined
      }
      events={events ?? []}
    >
      <div className="space-y-4">
        {project.site && (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('site')}: </span>
            {project.site.label} · {project.site.address}
          </p>
        )}
        {project.description && (
          <p className="whitespace-pre-line text-sm">{project.description}</p>
        )}

        {project.finance && (
          <section
            aria-label={t('money')}
            className="space-y-2 rounded-xl border bg-card shadow-card p-4"
          >
            <h2 className="text-base font-semibold">{t('money')}</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {project.budget && (
                <div>
                  <dt className="text-muted-foreground">{t('budgetShort')}</dt>
                  <dd className="font-medium tabular-nums">{money(project.budget)}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted-foreground">{t('invoiced')}</dt>
                <dd className="font-medium tabular-nums">{money(project.finance.invoiced)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('collected')}</dt>
                <dd className="font-medium tabular-nums">{money(project.finance.collected)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('expenses')}</dt>
                <dd className="font-medium tabular-nums">{money(project.finance.expenses)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('margin')}</dt>
                <dd className="font-medium tabular-nums">{money(project.finance.margin)}</dd>
              </div>
              {project.finance.budgetLeft !== null && (
                <div>
                  <dt className="text-muted-foreground">{t('budgetLeft')}</dt>
                  <dd
                    className={`font-medium tabular-nums ${project.finance.budgetLeft.startsWith('-') ? 'text-destructive' : ''}`}
                    data-testid="budget-left"
                  >
                    {money(project.finance.budgetLeft)}
                  </dd>
                </div>
              )}
            </dl>
            <p className="text-xs text-muted-foreground">{t('moneyNote')}</p>
          </section>
        )}

        <section
          aria-label={t('jobs')}
          className="space-y-2 rounded-xl border bg-card shadow-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{t('jobs')}</h2>
            {perms.includes('job.create') &&
              project.status !== 'COMPLETED' &&
              project.status !== 'CANCELLED' && (
                <a
                  href={`/app/jobs/new?customerId=${project.customer.id}&projectId=${project.id}`}
                  className="text-sm font-medium text-primary underline"
                >
                  {t('addJob')}
                </a>
              )}
          </div>
          {project.jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noJobs')}</p>
          ) : (
            <ul className="divide-y text-sm">
              {project.jobs.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/app/jobs/${j.id}`} className="underline-offset-4 hover:underline">
                    {j.number} {j.title}
                  </Link>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {j.scheduledStart && formatWhen(j.scheduledStart, locale, tz)}
                    <JobStatusBadge status={j.status as never} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {perms.includes('job.update') && (
          <ProjectForm customers={[]} project={project} currency={project.currency} />
        )}
      </div>
    </RecordDetail>
  );
}

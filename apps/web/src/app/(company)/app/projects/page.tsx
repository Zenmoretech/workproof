import type { Metadata } from 'next';
import { FolderKanban } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PROJECT_STATUSES } from '@workproof/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ProjectForm, type Project } from '@/features/projects/components/ProjectForm';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Projects' };

type ProjectRow = Project & { jobs: { total: number; completed: number } };

/** Projects (spec §5 /app/projects): a customer's larger piece of work, grouping its jobs. */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('projects');
  const ts = await getTranslations('projects.status');
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];
  const canCreate = perms.includes('job.create');
  const status = PROJECT_STATUSES.includes(sp.status as never) ? sp.status : undefined;

  const [projects, customers] = await Promise.all([
    serverGet<ProjectRow[]>(`/projects?limit=100${status ? `&status=${status}` : ''}`).then(
      (x) => x ?? [],
    ),
    canCreate && sp.new !== undefined
      ? serverGet<{ id: string; name: string }[]>('/customers?limit=100').then((x) => x ?? [])
      : Promise.resolve(null),
  ]);

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          canCreate && !customers ? (
            <a
              href="/app/projects?new"
              className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t('new')}
            </a>
          ) : undefined
        }
      />
      {customers && <ProjectForm customers={customers} currency={me.activeTenant.baseCurrency} />}
      <nav aria-label={t('statusFilter')} className="flex flex-wrap gap-2">
        {['', ...PROJECT_STATUSES].map((s) => (
          <a
            key={s || 'all'}
            href={s ? `/app/projects?status=${s}` : '/app/projects'}
            aria-current={(s || undefined) === status ? 'page' : undefined}
            className={`inline-flex h-9 items-center rounded-full border px-3 text-sm ${(s || undefined) === status ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
          >
            {s ? ts(s) : t('all')}
          </a>
        ))}
      </nav>
      {projects.length === 0 ? (
        <EmptyState icon={FolderKanban} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {projects.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
              <div className="min-w-0">
                <Link
                  href={`/app/projects/${p.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {p.number} · {p.name}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {p.customer.name}
                  {p.startDate ? ` · ${p.startDate} – ${p.endDate ?? t('open')}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <span>{t('jobsDone', { done: p.jobs.completed, total: p.jobs.total })}</span>
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                  {ts(p.status)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

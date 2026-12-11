import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { JOB_STATUSES } from '@workproof/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { JobTable } from '@/features/jobs/components/JobTable';
import type { JobSummary, StaffLane } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet, serverGetPage } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Jobs' };

const OPEN =
  'DRAFT,SCHEDULED,ASSIGNED,ACCEPTED,IN_PROGRESS,ON_HOLD,SUBMITTED,AWAITING_APPROVAL,REWORK_REQUIRED';
const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

/** Jobs list (spec F5: /app/jobs): search, filters by status, person and day. */
export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('jobs');
  const tStatus = await getTranslations('status.job');
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];

  const qs = new URLSearchParams({ limit: '50' });
  if (sp.q) qs.set('q', sp.q.slice(0, 100));
  const status =
    sp.status === 'all'
      ? ''
      : sp.status && JOB_STATUSES.includes(sp.status as never)
        ? sp.status
        : OPEN;
  if (status) qs.set('status', status);
  if (sp.assigneeId && /^[0-9a-f-]{36}$/i.test(sp.assigneeId)) qs.set('assigneeId', sp.assigneeId);
  if (sp.customerId && /^[0-9a-f-]{36}$/i.test(sp.customerId)) qs.set('customerId', sp.customerId);
  if (sp.cursor && /^[A-Za-z0-9_-]{1,200}$/.test(sp.cursor)) qs.set('cursor', sp.cursor);

  const [page, staff] = await Promise.all([
    serverGetPage<JobSummary>(`/jobs?${qs}`),
    perms.includes('job.read')
      ? serverGet<StaffLane[]>(
          `/scheduling/staff?from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date().toISOString()}`,
        ).then((s) => s ?? [])
      : Promise.resolve([] as StaffLane[]),
  ]);
  const jobs = page?.items ?? [];
  const next = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1]));
  if (page?.nextCursor) next.set('cursor', page.nextCursor);

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          perms.includes('job.create') ? (
            <Link
              href="/app/jobs/new"
              className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {t('new')}
            </Link>
          ) : undefined
        }
      />
      <form
        method="get"
        role="search"
        aria-label={t('filters')}
        className="grid gap-3 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-4"
      >
        <label className="space-y-1 text-sm font-medium sm:col-span-2">
          <span>{t('search')}</span>
          <input type="search" name="q" defaultValue={sp.q ?? ''} className={control} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{t('statusFilter')}</span>
          <select name="status" defaultValue={sp.status ?? ''} className={control}>
            <option value="">{t('openJobs')}</option>
            <option value="all">{t('allJobs')}</option>
            {JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {tStatus(s)}
              </option>
            ))}
          </select>
        </label>
        {staff.length > 0 && (
          <label className="space-y-1 text-sm font-medium">
            <span>{t('person')}</span>
            <select name="assigneeId" defaultValue={sp.assigneeId ?? ''} className={control}>
              <option value="">{t('anyone')}</option>
              {staff.map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="sm:col-span-4">
          <Button type="submit">{t('apply')}</Button>
        </div>
      </form>
      <JobTable jobs={jobs} timeZone={me.activeTenant.timezone} />
      {page?.nextCursor && (
        <Link
          href={`/app/jobs?${next}`}
          className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
        >
          {t('more')}
        </Link>
      )}
    </div>
  );
}

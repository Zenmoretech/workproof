import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ACTIVITY_ENTITY_TYPES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { ActivityEntry } from '@/features/activity/components/ActivityEntry';
import { CorrectionForm } from '@/features/activity/components/CorrectionForm';
import { describeEvents } from '@/features/activity/describe';
import {
  ACTION_GROUPS,
  activityApiQuery,
  activityPageHref,
  cleanFilters,
} from '@/features/activity/query';
import type { ActivityEvent } from '@/features/activity/types';
import type { Member } from '@/features/team/types';
import { requireSession } from '@/lib/require-session';
import { serverGet, serverGetPage } from '@/lib/server-api';
import { ScrollText } from 'lucide-react';

export const metadata: Metadata = { title: 'Activity log' };

const control =
  'h-touch w-full rounded-xl border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Settings → Activity log (spec F4, AC-11): every critical change in the company,
 * newest first, with who, when, why and any corrections. Read-only; corrections
 * are added beside entries, never over them.
 */
export default async function ActivityLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('activity');
  const timeZone = me.activeTenant?.timezone ?? 'UTC';
  const perms = me.membership?.permissions ?? [];
  const filters = cleanFilters(await searchParams);

  const [page, members] = await Promise.all([
    serverGetPage<ActivityEvent>(`/activity?${activityApiQuery(filters, timeZone)}`),
    perms.includes('user.read')
      ? serverGet<Member[]>('/users?limit=100').then((m) => m ?? [])
      : Promise.resolve([] as Member[]),
  ]);

  if (!page) {
    return (
      <div className="max-w-3xl space-y-4">
        <Header t={t} />
        <Alert tone="info" title={t('branchLimited')} />
      </div>
    );
  }

  const views = await describeEvents(page.items, timeZone);
  const canCorrect = perms.includes('audit.correct');
  const { cursor: _, ...withoutCursor } = filters;
  const filtered = Object.keys(withoutCursor).length > 0;

  return (
    <div className="max-w-4xl space-y-6">
      <Header t={t} />

      {/* A plain GET form: filtering works before (and without) JavaScript. */}
      <form
        method="get"
        role="search"
        aria-label={t('filters')}
        className="grid gap-3 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {filters.entityId && (
          <>
            <input type="hidden" name="entityType" value={filters.entityType} />
            <input type="hidden" name="entityId" value={filters.entityId} />
          </>
        )}
        {!filters.entityId && (
          <label className="space-y-1 text-sm font-medium">
            <span>{t('recordType')}</span>
            <select name="entityType" defaultValue={filters.entityType ?? ''} className={control}>
              <option value="">{t('allRecords')}</option>
              {ACTIVITY_ENTITY_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`entity.${k}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="space-y-1 text-sm font-medium">
          <span>{t('actionGroup')}</span>
          <select name="action" defaultValue={filters.action ?? ''} className={control}>
            <option value="">{t('allActions')}</option>
            {ACTION_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(`group.${g}`)}
              </option>
            ))}
          </select>
        </label>
        {members.length > 0 && (
          <label className="space-y-1 text-sm font-medium">
            <span>{t('person')}</span>
            <select name="actorId" defaultValue={filters.actorId ?? ''} className={control}>
              <option value="">{t('anyone')}</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="space-y-1 text-sm font-medium">
          <span>{t('from')}</span>
          <input type="date" name="from" defaultValue={filters.from} className={control} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{t('to')}</span>
          <input type="date" name="to" defaultValue={filters.to} className={control} />
        </label>
        <div className="flex items-end gap-2">
          <Button type="submit">{t('apply')}</Button>
          {/* A plain link: clearing always loads the page fresh. */}
          {filtered && (
            <a
              href="/app/settings/activity"
              className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
            >
              {t('clear')}
            </a>
          )}
        </div>
      </form>

      {filters.entityId && (
        <p className="text-sm text-muted-foreground">
          {t('oneRecord', { kind: t(`entity.${filters.entityType}`) })}{' '}
          <Link
            href={activityPageHref({
              ...withoutCursor,
              entityType: undefined,
              entityId: undefined,
            })}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('showAll')}
          </Link>
        </p>
      )}

      {views.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={filtered ? t('emptyFiltered') : t('empty')}
          body={t('emptyBody')}
        />
      ) : (
        <ol className="divide-y rounded-xl border bg-card shadow-card" aria-label={t('title')}>
          {views.map((v) => (
            <ActivityEntry key={v.id} view={v} className="p-4">
              <p className="mt-1 text-xs">
                <span className="text-muted-foreground">{t(`entity.${v.entityType}`)}</span>
                {v.href && (
                  <>
                    {' · '}
                    <Link
                      href={v.href}
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {t('openRecord')}
                    </Link>
                  </>
                )}
              </p>
              {canCorrect && !v.isCorrection && (
                <CorrectionForm
                  eventId={v.id}
                  timeZone={timeZone}
                  shownIds={v.corrections.map((c) => c.id)}
                />
              )}
            </ActivityEntry>
          ))}
        </ol>
      )}

      <nav aria-label={t('pages')} className="flex gap-3">
        {filters.cursor && (
          <Link
            href={activityPageHref(withoutCursor)}
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {t('newest')}
          </Link>
        )}
        {page.nextCursor && (
          <Link
            href={activityPageHref({ ...withoutCursor, cursor: page.nextCursor })}
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {t('older')}
          </Link>
        )}
      </nav>
    </div>
  );
}

function Header({ t }: { t: Awaited<ReturnType<typeof getTranslations<'activity'>>> }) {
  return (
    <div>
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
    </div>
  );
}

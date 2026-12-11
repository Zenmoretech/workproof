import type { Metadata } from 'next';
import { FileText, Images } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { EVIDENCE_TYPES } from '@workproof/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import type { Evidence } from '@/features/jobs/types';
import { formatWhen } from '@/features/jobs/time';
import { requireSession } from '@/lib/require-session';
import { serverGet, serverGetPage } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Evidence' };

type LibraryItem = Evidence & {
  job: { id: string; number: string; title: string; customer: { id: string; name: string } };
};

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const control = 'h-touch rounded-xl border border-input bg-card px-3 text-base';

/**
 * The evidence library (spec §5 /app/evidence): photos and files from every job
 * the person may see, newest first, with filters. Each file opens on its job,
 * where it can be checked, shared or deleted.
 */
export default async function EvidenceLibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('evidenceLibrary');
  const te = await getTranslations('evidence');
  const tType = await getTranslations('evidence.type');
  const locale = await getLocale();
  const sp = await searchParams;
  const tz = me.activeTenant.timezone;

  const qs = new URLSearchParams({ limit: '48' });
  const filters: Record<string, string> = {};
  if (sp.customerId && UUID.test(sp.customerId)) filters.customerId = sp.customerId;
  if (sp.evidenceType && (EVIDENCE_TYPES as readonly string[]).includes(sp.evidenceType))
    filters.evidenceType = sp.evidenceType;
  if (sp.visibility === 'INTERNAL' || sp.visibility === 'CUSTOMER_VISIBLE')
    filters.visibility = sp.visibility;
  if (sp.from && DAY.test(sp.from)) filters.from = sp.from;
  if (sp.to && DAY.test(sp.to)) filters.to = sp.to;
  for (const [k, v] of Object.entries(filters)) qs.set(k, v);
  if (sp.cursor && /^[A-Za-z0-9_-]{1,200}$/.test(sp.cursor)) qs.set('cursor', sp.cursor);

  const [page, customers] = await Promise.all([
    serverGetPage<LibraryItem>(`/evidence?${qs}`),
    serverGet<{ id: string; name: string }[]>('/customers?limit=100').then((x) => x ?? []),
  ]);
  const items = page?.items ?? [];
  const more = page?.nextCursor
    ? `/app/evidence?${new URLSearchParams({ ...filters, cursor: page.nextCursor })}`
    : null;

  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <form
        method="get"
        aria-label={t('filters')}
        className="flex flex-wrap items-end gap-3 rounded-xl border bg-card shadow-card p-4"
      >
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('customer')}</span>
          <select name="customerId" defaultValue={filters.customerId ?? ''} className={control}>
            <option value="">{t('all')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('type')}</span>
          <select name="evidenceType" defaultValue={filters.evidenceType ?? ''} className={control}>
            <option value="">{t('all')}</option>
            {EVIDENCE_TYPES.map((x) => (
              <option key={x} value={x}>
                {tType(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('visibility')}</span>
          <select name="visibility" defaultValue={filters.visibility ?? ''} className={control}>
            <option value="">{t('all')}</option>
            <option value="INTERNAL">{te('internal')}</option>
            <option value="CUSTOMER_VISIBLE">{te('customerVisible')}</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('from')}</span>
          <input type="date" name="from" defaultValue={filters.from} className={control} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('to')}</span>
          <input type="date" name="to" defaultValue={filters.to} className={control} />
        </label>
        <Button type="submit">{t('show')}</Button>
      </form>

      {items.length === 0 ? (
        <EmptyState icon={Images} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('title')}>
          {items.map((e) => (
            <li
              key={e.id}
              className="overflow-hidden rounded-xl border bg-card shadow-card"
              data-testid="library-item"
            >
              {e.url && e.mediaType.startsWith('image/') ? (
                <a href={e.url} target="_blank" rel="noopener noreferrer" className="block">
                  <img
                    src={e.thumbnailUrl ?? e.url}
                    alt={e.caption ?? te('photoAlt', { type: tType(e.evidenceType) })}
                    loading="lazy"
                    className="aspect-video w-full bg-muted object-cover"
                  />
                </a>
              ) : (
                <a
                  href={e.url ?? '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex aspect-video items-center justify-center gap-2 bg-muted text-sm font-medium underline"
                >
                  <FileText aria-hidden className="size-5" />
                  {e.fileName}
                </a>
              )}
              <div className="space-y-1 p-3 text-sm">
                <p className="flex flex-wrap gap-2">
                  <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
                    {tType(e.evidenceType)}
                  </span>
                  <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
                    {te(e.visibility === 'CUSTOMER_VISIBLE' ? 'customerVisible' : 'internal')}
                  </span>
                </p>
                <p>
                  <Link
                    href={`/app/jobs/${e.job.id}/evidence`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {e.job.number} {e.job.title}
                  </Link>
                </p>
                <p className="text-muted-foreground">{e.job.customer.name}</p>
                {e.caption && <p>{e.caption}</p>}
                <p className="text-xs text-muted-foreground">
                  {te('receivedBy', {
                    name: e.uploadedBy.name ?? te('someone'),
                    when: formatWhen(e.receivedAt, locale, tz) ?? '',
                  })}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <Link
          href={more}
          className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
        >
          {t('more')}
        </Link>
      )}
    </div>
  );
}

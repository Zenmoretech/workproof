import type { Metadata } from 'next';
import { CheckCircle2 } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatWhen } from '@/features/jobs/time';
import type { PortalApproval, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Approvals' };

const OPEN = ['PENDING', 'CLARIFICATION_REQUESTED'];

/** Finished work waiting for the customer's approval, and past decisions (spec §6.8). */
export default async function PortalApprovalsPage() {
  await requirePortal();
  const t = await getTranslations('portal.approvals');
  const ts = await getTranslations('jobs.approvals.status');
  const locale = await getLocale();
  const [rows, summary] = await Promise.all([
    serverGet<PortalApproval[]>('/portal/approvals').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  const tz = summary?.timeZone ?? 'UTC';
  const open = rows.filter((a) => OPEN.includes(a.status));
  const done = rows.filter((a) => !OPEN.includes(a.status));

  const list = (items: PortalApproval[]) => (
    <ul className="divide-y rounded-xl border bg-card shadow-card">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <a
              href={`/portal/approvals/${a.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {a.summary.jobNumber} {a.summary.title}
            </a>
            <p className="text-sm text-muted-foreground">
              {a.decidedAt
                ? t('decidedOn', { when: formatWhen(a.decidedAt, locale, tz) ?? '' })
                : t('requestedOn', { when: formatWhen(a.requestedAt, locale, tz) ?? '' })}
            </p>
          </div>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
            {ts.has(a.status) ? ts(a.status) : a.status}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {rows.length === 0 ? (
        <EmptyState icon={CheckCircle2} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-semibold">{t('waiting')}</h2>
            {open.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('nothingWaiting')}</p>
            ) : (
              list(open)
            )}
          </section>
          {done.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-base font-semibold">{t('history')}</h2>
              {list(done)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { CustomerApproval } from '@/features/approvals/components/CustomerApproval';
import { formatWhen } from '@/features/jobs/time';
import { CustomerEvidence } from '@/features/portal/components/CustomerEvidence';
import type { PortalApprovalView, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Review the work' };

/** One approval request: the work summary, the proof, and the customer's decision. */
export default async function PortalApprovalPage({
  params,
}: {
  params: Promise<{ approvalId: string }>;
}) {
  await requirePortal();
  const { approvalId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(approvalId)) notFound();
  const t = await getTranslations('approve');
  const tp = await getTranslations('portal.approvals');
  const ts = await getTranslations('jobs.approvals.status');
  const locale = await getLocale();
  const [view, summary] = await Promise.all([
    serverGet<PortalApprovalView>(`/portal/approvals/${approvalId}`),
    serverGet<PortalSummary>('/portal/summary'),
  ]);
  if (!view) notFound();
  const s = view.summary;
  const open = view.status === 'PENDING' || view.status === 'CLARIFICATION_REQUESTED';

  return (
    <div className="max-w-3xl space-y-5">
      <p>
        <a
          href="/portal/approvals"
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          {tp('back')}
        </a>
      </p>
      <PageHeader
        title={t('title', { job: `${s.jobNumber} ${s.title}` })}
        description={view.site ? `${view.site.label}, ${view.site.address}` : undefined}
      />

      <section className="space-y-2 rounded-xl border bg-card p-5 shadow-card">
        <h2 className="text-base font-semibold">{t('summary')}</h2>
        {s.completedTasks.length > 0 && (
          <ul className="list-disc pl-5 text-sm">
            {s.completedTasks.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        {s.checklist && (
          <p className="text-sm">
            {t('checklist', {
              name: s.checklist.name,
              answered: s.checklist.answered,
              total: s.checklist.total,
            })}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">{t('evidence')}</h2>
        <CustomerEvidence evidence={view.evidence} />
      </section>

      {open ? (
        <CustomerApproval portalApprovalId={view.id} requestVersion={view.requestVersion} />
      ) : (
        <div role="status" className="space-y-1 rounded-xl border bg-card p-5 text-sm shadow-card">
          <p className="font-semibold">{ts.has(view.status) ? ts(view.status) : view.status}</p>
          {view.decidedAt && (
            <p>
              {tp('decidedOn', {
                when: formatWhen(view.decidedAt, locale, summary?.timeZone ?? 'UTC') ?? '',
              })}
            </p>
          )}
          {view.comment && <p>{t('yourComment', { comment: view.comment })}</p>}
        </div>
      )}
    </div>
  );
}

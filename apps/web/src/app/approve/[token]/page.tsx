import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CustomerApproval } from '@/features/approvals/components/CustomerApproval';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Review the work', robots: { index: false } };

interface LinkView {
  company: string;
  status: string;
  requestVersion: number;
  approverName: string | null;
  summary: {
    jobNumber: string;
    title: string;
    completedTasks: string[];
    checklist: { name: string; answered: number; total: number } | null;
    submittedAt: string | null;
  };
  customer: string;
  site: { label: string; address: string } | null;
  evidence: {
    id: string;
    mediaType: string;
    caption: string | null;
    evidenceType: string;
    receivedAt: string | null;
    url: string;
  }[];
}

/**
 * The customer's approval page (spec F11 "Customer approval": work summary,
 * evidence, decision, comment, receipt). Reached by a one-time link; no account.
 */
export default async function ApprovePage({ params }: { params: Promise<{ token: string }> }) {
  const t = await getTranslations('approve');
  const { token } = await params;
  const view = /^[A-Za-z0-9_-]{20,200}$/.test(token)
    ? await serverGet<LinkView>(`/approvals/link/${token}`).catch(() => null)
    : null;

  if (!view) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-lg place-items-center px-6 text-center">
        <div>
          <h1 className="text-xl font-semibold">{t('invalidTitle')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('invalidBody')}</p>
        </div>
      </main>
    );
  }

  const s = view.summary;
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <header>
        <p className="text-sm text-muted-foreground">{view.company}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('title', { job: `${s.jobNumber} ${s.title}` })}
        </h1>
        <p className="mt-1 text-sm">
          {view.customer}
          {view.site ? ` · ${view.site.label}, ${view.site.address}` : ''}
        </p>
      </header>

      <section
        aria-labelledby="summary-heading"
        className="space-y-2 rounded-xl border bg-card shadow-card p-4"
      >
        <h2 id="summary-heading" className="text-base font-semibold">
          {t('summary')}
        </h2>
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

      <section aria-labelledby="evidence-heading" className="space-y-2">
        <h2 id="evidence-heading" className="text-base font-semibold">
          {t('evidence')}
        </h2>
        {view.evidence.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noEvidence')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {view.evidence.map((e) => (
              <li key={e.id} className="overflow-hidden rounded-xl border bg-card shadow-card">
                {e.mediaType.startsWith('image/') ? (
                  <img
                    src={e.url}
                    alt={e.caption ?? t('photo')}
                    className="aspect-video w-full bg-muted object-cover"
                  />
                ) : e.mediaType.startsWith('video/') ? (
                  <video
                    src={e.url}
                    controls
                    preload="metadata"
                    className="aspect-video w-full bg-muted"
                  />
                ) : (
                  <a
                    href={e.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-4 text-sm underline"
                  >
                    {t('openDocument')}
                  </a>
                )}
                {e.caption && <p className="p-2 text-sm">{e.caption}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {view.status === 'PENDING' || view.status === 'CLARIFICATION_REQUESTED' ? (
        <CustomerApproval token={token} requestVersion={view.requestVersion} />
      ) : (
        <p className="rounded-xl border bg-card shadow-card p-4 text-sm">{t('alreadyDecided')}</p>
      )}
    </main>
  );
}

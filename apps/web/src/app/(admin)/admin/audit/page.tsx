import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Platform audit log' };

/** What platform staff did (spec F16, append-only). */
export default async function AdminAuditPage() {
  const t = await getTranslations('admin.audit');
  const rows =
    (await serverGet<
      {
        id: string;
        action: string;
        actor: string | null;
        tenantId: string | null;
        reason: string | null;
        occurredAt: string;
      }[]
    >('/admin/audit')) ?? [];
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <ol className="divide-y rounded-xl border bg-card shadow-card text-sm">
          {rows.map((r) => (
            <li key={r.id} className="p-3">
              <p className="font-medium">{r.action}</p>
              <p className="text-muted-foreground">
                {r.actor ?? '—'} · {new Date(r.occurredAt).toLocaleString()}
                {r.tenantId ? ` · ${r.tenantId}` : ''}
              </p>
              {r.reason && <p>{t('reason', { reason: r.reason })}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

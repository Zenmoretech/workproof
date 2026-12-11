import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { gb } from '@/features/admin/server';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Support view' };

interface SupportView {
  company: { id: string; name: string; status: string; countryCode: string; timezone: string };
  grant: { reason: string; expiresAt: string };
  usage: { users: number; jobsThisMonth: number; storageBytes: number };
  jobs: Record<string, number>;
  customers: number;
  invoices: Record<string, number>;
  failedIntegrationEvents: number;
}

/**
 * A read-only company summary for support (spec §14 break-glass): only with an
 * approved, unexpired grant, and each look is recorded in the company's own log.
 */
export default async function SupportViewPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const t = await getTranslations('admin.support');
  const { tenantId } = await params;
  const view = /^[0-9a-f-]{36}$/i.test(tenantId)
    ? await serverGet<SupportView>(`/admin/tenants/${tenantId}/support-view`)
    : null;
  if (!view) {
    return (
      <div className="max-w-2xl space-y-4">
        <PageHeader title={t('viewTitle')} />
        <p className="rounded-xl border bg-card shadow-card p-4 text-sm">{t('noGrant')}</p>
        <Link href="/admin/support" className="text-sm font-medium text-primary underline">
          {t('goRequest')}
        </Link>
      </div>
    );
  }
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title={view.company.name}
        description={t('grant', {
          reason: view.grant.reason,
          until: new Date(view.grant.expiresAt).toLocaleString(),
        })}
      />
      <p className="rounded-md bg-warning/15 p-3 text-sm">{t('logged')}</p>
      <dl className="grid gap-3 rounded-xl border bg-card shadow-card p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{t('status')}</dt>
          <dd>{view.company.status}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('country')}</dt>
          <dd>
            {view.company.countryCode} · {view.company.timezone}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('people')}</dt>
          <dd>{view.usage.users}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('storage')}</dt>
          <dd>{gb(view.usage.storageBytes)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('customers')}</dt>
          <dd>{view.customers}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('failedEvents')}</dt>
          <dd>{view.failedIntegrationEvents}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">{t('jobs')}</dt>
          <dd>
            {Object.entries(view.jobs)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ') || '—'}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">{t('invoices')}</dt>
          <dd>
            {Object.entries(view.invoices)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ') || '—'}
          </dd>
        </div>
      </dl>
    </div>
  );
}

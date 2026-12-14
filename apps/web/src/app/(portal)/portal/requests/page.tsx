import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { RequestForm } from '@/features/portal/components/PortalForms';
import { RequestList } from '@/features/portal/components/RequestList';
import type { CustomerRequest, PortalSite, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Requests' };

/** Ask the company for work, and follow up on earlier requests (spec §5 customer portal). */
export default async function PortalRequestsPage() {
  await requirePortal();
  const t = await getTranslations('portal.requests');
  const locale = await getLocale();
  const [requests, sites, summary] = await Promise.all([
    serverGet<CustomerRequest[]>('/portal/requests').then((x) => x ?? []),
    serverGet<PortalSite[]>('/portal/sites').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <RequestForm kind="SERVICE" sites={sites} />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t('yours')}</h2>
        <RequestList
          requests={requests.filter((r) => r.kind === 'SERVICE')}
          locale={locale}
          timeZone={summary?.timeZone ?? 'UTC'}
        />
      </section>
    </div>
  );
}

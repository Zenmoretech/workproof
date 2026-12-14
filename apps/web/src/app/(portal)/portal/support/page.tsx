import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { RequestForm } from '@/features/portal/components/PortalForms';
import { RequestList } from '@/features/portal/components/RequestList';
import type { CustomerRequest, PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Support' };

/** Questions and complaints for the company, and their replies. */
export default async function PortalSupportPage() {
  const me = await requirePortal();
  const t = await getTranslations('portal.support');
  const locale = await getLocale();
  const [requests, summary] = await Promise.all([
    serverGet<CustomerRequest[]>('/portal/requests').then((x) => x ?? []),
    serverGet<PortalSummary>('/portal/summary'),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={t('title')}
        description={t('description', { company: me.portal.companyName })}
      />
      <RequestForm kind="SUPPORT" />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t('yours')}</h2>
        <RequestList
          requests={requests.filter((r) => r.kind === 'SUPPORT')}
          locale={locale}
          timeZone={summary?.timeZone ?? 'UTC'}
        />
      </section>
    </div>
  );
}

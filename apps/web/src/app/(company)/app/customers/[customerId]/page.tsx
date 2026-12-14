import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { RecordDetail } from '@/components/shared/RecordDetail';
import {
  ContactsPanel,
  DataPanel,
  NotesPanel,
  ProfilePanel,
  SitesPanel,
} from '@/features/customers/components/CustomerPanels';
import {
  CustomerHistory,
  type CustomerHistoryData,
} from '@/features/customers/components/CustomerHistory';
import { CustomerStatusBadge } from '@/features/customers/components/CustomerStatusBadge';
import type { ActivityEvent } from '@/features/activity/types';
import { ExtraFieldsPanel } from '@/features/custom-fields/components/ExtraFieldsPanel';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import type { Customer, Note } from '@/features/customers/types';
import {
  PortalAccessPanel,
  type PortalAccount,
} from '@/features/portal/components/CompanyPortalParts';
import { canOpenFullLog } from '@/lib/viewer';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Customer' };

/** One customer (spec F3: /app/customers/[customerId]). */
export default async function CustomerPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('customers');
  const { customerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) notFound();

  const [customer, notes, events, history, locale, portalAccounts, fields] = await Promise.all([
    serverGet<Customer>(`/customers/${customerId}`),
    serverGet<Note[]>(`/customers/${customerId}/notes`),
    serverGet<ActivityEvent[]>(`/customers/${customerId}/activity?limit=15`),
    serverGet<CustomerHistoryData>(`/customers/${customerId}/history`),
    getLocale(),
    // Null when the plan has no customer portal: the panel then stays hidden.
    serverGet<PortalAccount[]>(`/customers/${customerId}/portal-accounts`),
    serverGet<CustomFieldDef[]>('/custom-fields?entity=CUSTOMER&includeArchived=true'),
  ]);
  if (!customer) notFound();

  const perms = me.membership?.permissions ?? [];
  const canEdit = perms.includes('customer.update');
  const fullLog = canOpenFullLog(me)
    ? `/app/settings/activity?entityType=customer&entityId=${customer.id}`
    : undefined;

  return (
    <RecordDetail
      kind="customer"
      id={customer.id}
      title={customer.name}
      labels={{ owner: t('detail.typeLabel'), nextAction: t('detail.channelLabel') }}
      status={<CustomerStatusBadge status={customer.status} anonymized={customer.anonymized} />}
      owner={t(`type.${customer.customerType}`)}
      nextAction={customer.preferredChannel ? t(`channel.${customer.preferredChannel}`) : undefined}
      events={events ?? []}
      fullLogHref={fullLog}
    >
      <div className="space-y-4">
        <ProfilePanel customer={customer} canEdit={canEdit} />
        <ExtraFieldsPanel
          fields={fields ?? []}
          values={customer.customFields ?? {}}
          canEdit={canEdit && !customer.anonymized}
          path={`/customers/${customer.id}`}
        />
        <ContactsPanel customer={customer} canEdit={canEdit} />
        <SitesPanel customer={customer} canEdit={canEdit} />
        {portalAccounts && (
          <PortalAccessPanel
            customerId={customer.id}
            accounts={portalAccounts}
            canEdit={canEdit && !customer.anonymized && me.user.emailVerified}
          />
        )}
        <NotesPanel
          customerId={customer.id}
          notes={notes ?? []}
          canAdd={canEdit && !customer.anonymized}
        />
        {history && (
          <CustomerHistory
            customerId={customer.id}
            history={history}
            locale={locale}
            timeZone={me.activeTenant.timezone}
          />
        )}
        <DataPanel
          customer={customer}
          canExport={perms.includes('customer.export')}
          canAnonymize={canEdit}
          emailVerified={me.user.emailVerified}
        />
      </div>
    </RecordDetail>
  );
}

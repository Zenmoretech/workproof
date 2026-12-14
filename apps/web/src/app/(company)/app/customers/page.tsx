import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { CustomerList } from '@/features/customers/components/CustomerList';
import type { CustomerSummary } from '@/features/customers/types';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Customers' };

/** Customers (spec F3: /app/customers). Shows active customers unless asked otherwise. */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; type?: string }>;
}) {
  const me = await requireSession();
  const t = await getTranslations('customers');
  const sp = await searchParams;

  const qs = new URLSearchParams({ limit: '100' });
  if (sp.q) qs.set('q', sp.q.slice(0, 100));
  if (sp.type === 'INDIVIDUAL' || sp.type === 'BUSINESS') qs.set('type', sp.type);
  if (sp.status === 'INACTIVE') qs.set('status', 'INACTIVE');
  else if (sp.status !== 'ALL') qs.set('status', 'ACTIVE');

  const [customers, fields] = await Promise.all([
    serverGet<CustomerSummary[]>(`/customers?${qs.toString()}`).then((x) => x ?? []),
    serverGet<CustomFieldDef[]>('/custom-fields?entity=CUSTOMER').then((x) => x ?? []),
  ]);
  const perms = me.membership?.permissions ?? [];

  return (
    <div className="max-w-4xl">
      <PageHeader title={t('title')} description={t('description')} />
      <CustomerList
        customers={customers}
        canCreate={perms.includes('customer.create')}
        customFields={fields}
        canExport={perms.includes('customer.export') && me.user.emailVerified}
      />
    </div>
  );
}

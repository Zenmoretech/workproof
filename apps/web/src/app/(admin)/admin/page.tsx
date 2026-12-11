import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Platform' };

/** Platform overview (spec F16). */
export default async function AdminOverviewPage() {
  const t = await getTranslations('admin');
  const data = await serverGet<{
    tenants: Record<string, number>;
    users: number;
    subscriptions: Record<string, number>;
  }>('/admin/overview');
  if (!data) {
    return (
      <div className="max-w-2xl space-y-4">
        <PageHeader title={t('title')} />
        <p className="rounded-xl border bg-card shadow-card p-4 text-sm">{t('needMfa')}</p>
      </div>
    );
  }
  const cards = [
    { label: t('activeCompanies'), value: data.tenants.ACTIVE ?? 0 },
    { label: t('suspendedCompanies'), value: data.tenants.SUSPENDED ?? 0 },
    { label: t('users'), value: data.users },
    { label: t('paying'), value: data.subscriptions.ACTIVE ?? 0 },
    { label: t('trialing'), value: data.subscriptions.TRIALING ?? 0 },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <ul className="grid gap-3 sm:grid-cols-5">
        {cards.map((c) => (
          <li key={c.label} className="rounded-xl border bg-card shadow-card p-4">
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className="text-2xl font-semibold tabular-nums">{c.value}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { TenantActions } from '@/features/admin/components/AdminManagers';
import { adminPlans, adminTenants, gb } from '@/features/admin/server';

export const metadata: Metadata = { title: 'Companies' };

/** Companies (spec F16): status, plan, usage; suspend with a reason; set the plan. */
export default async function AdminTenantsPage() {
  const t = await getTranslations('admin.tenants');
  const [tenants, plans] = await Promise.all([adminTenants(), adminPlans()]);
  return (
    <div className="space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <ul className="space-y-3">
        {tenants.map((x) => (
          <li
            key={x.id}
            className="space-y-2 rounded-xl border bg-card shadow-card p-4"
            data-testid="tenant"
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{x.name}</p>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${x.status === 'ACTIVE' ? 'bg-success/15' : 'bg-destructive/10 text-destructive'}`}
              >
                {t(`status.${x.status}`)}
              </span>
              <span className="text-xs text-muted-foreground">
                {x.plan ? `${x.plan.name} · ${t(`sub.${x.plan.status}`)}` : t('noPlan')} ·{' '}
                {t('usage', {
                  users: x.usage.users,
                  jobs: x.usage.jobsThisMonth,
                  storage: gb(x.usage.storageBytes),
                })}
              </span>
              <Link
                href={`/admin/tenants/${x.id}`}
                className="ml-auto text-sm font-medium text-primary underline"
              >
                {t('supportView')}
              </Link>
            </div>
            {x.statusReason && <p className="text-sm">{t('why', { reason: x.statusReason })}</p>}
            <TenantActions tenantId={x.id} status={x.status} plans={plans} />
          </li>
        ))}
      </ul>
    </div>
  );
}

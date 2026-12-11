import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Subscription' };

interface CompanyPlan {
  plan: {
    name: string;
    priceMonthly: string;
    currency: string;
    limits: { users?: number | null; jobsPerMonth?: number | null; storageGb?: number | null };
    modules: string[];
  } | null;
  status: string;
  currentPeriodEnd: string | null;
  modules: string[] | 'all';
  usage: { users: number; jobsThisMonth: number; storageBytes: number };
}

/** Settings > Subscription (spec F16: /app/settings/subscription): plan, limits and usage. */
export default async function SubscriptionPage() {
  await requireSession();
  const t = await getTranslations('subscription');
  const tm = await getTranslations('modules');
  const data = await serverGet<CompanyPlan>('/company/subscription');
  if (!data) return null;
  const gb = (data.usage.storageBytes / 1024 ** 3).toFixed(2);
  const limits = data.plan?.limits ?? {};
  const row = (label: string, used: string | number, limit: number | null | undefined) => (
    <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-0">
      <dt>{label}</dt>
      <dd className="tabular-nums">
        {limit
          ? t('usedOf', { used: String(used), limit })
          : t('usedNoLimit', { used: String(used) })}
      </dd>
    </div>
  );
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <section
        className="space-y-1 rounded-xl border bg-card shadow-card p-4"
        aria-label={t('plan')}
      >
        <p className="text-xl font-semibold">{data.plan?.name ?? t('trial')}</p>
        {data.plan && (
          <p className="text-sm text-muted-foreground">
            {t('price', { price: data.plan.priceMonthly, currency: data.plan.currency })}
          </p>
        )}
        <p className="text-sm">
          {t(`status.${data.status}`)}
          {data.currentPeriodEnd
            ? ` · ${t('renews', { date: data.currentPeriodEnd.slice(0, 10) })}`
            : ''}
        </p>
      </section>
      <section
        className="rounded-xl border bg-card shadow-card p-4"
        aria-labelledby="usage-heading"
      >
        <h3 id="usage-heading" className="text-sm font-semibold">
          {t('usage')}
        </h3>
        <dl>
          {row(t('users'), data.usage.users, limits.users)}
          {row(t('jobs'), data.usage.jobsThisMonth, limits.jobsPerMonth)}
          {row(t('storage'), `${gb} GB`, limits.storageGb)}
        </dl>
      </section>
      <section
        className="rounded-xl border bg-card shadow-card p-4"
        aria-labelledby="modules-heading"
      >
        <h3 id="modules-heading" className="text-sm font-semibold">
          {t('modules')}
        </h3>
        <p className="mt-1 text-sm">
          {data.modules === 'all'
            ? t('allModules')
            : data.modules.map((m) => (tm.has(m) ? tm(m) : m)).join(', ')}
        </p>
      </section>
      <p className="text-xs text-muted-foreground">{t('changeNote')}</p>
    </div>
  );
}

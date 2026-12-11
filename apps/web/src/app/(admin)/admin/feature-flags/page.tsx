import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { FlagForm } from '@/features/admin/components/AdminManagers';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Feature flags' };

/** Feature switches: on for everyone, or for chosen companies (spec F16). */
export default async function AdminFlagsPage() {
  const t = await getTranslations('admin.flags');
  const flags =
    (await serverGet<{ key: string; description: string; enabled: boolean; tenantIds: string[] }[]>(
      '/admin/feature-flags',
    )) ?? [];
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <ul className="space-y-3">
        {flags.map((f) => (
          <li key={f.key} className="rounded-xl border bg-card shadow-card p-3">
            <FlagForm
              flagKey={f.key}
              description={f.description}
              enabled={f.enabled}
              tenantIds={f.tenantIds}
            />
          </li>
        ))}
      </ul>
      <section className="space-y-2 rounded-xl border bg-card shadow-card p-3">
        <h2 className="text-base font-semibold">{t('new')}</h2>
        <FlagForm />
      </section>
    </div>
  );
}

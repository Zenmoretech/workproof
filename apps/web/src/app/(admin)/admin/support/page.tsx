import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { SupportAccessActions } from '@/features/admin/components/AdminManagers';
import { adminTenants } from '@/features/admin/server';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Support access' };

interface Access {
  id: string;
  tenantId: string;
  tenantName: string;
  requestedBy: string;
  reason: string;
  status: string;
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
}

/**
 * Break-glass support access (spec §14): ask with a reason, a second admin
 * approves, it ends on its own, and every use is logged on both sides.
 */
export default async function AdminSupportPage() {
  const me = await requireSession();
  const t = await getTranslations('admin.support');
  const [requests, tenants] = await Promise.all([
    serverGet<Access[]>('/admin/support-access').then((x) => x ?? []),
    adminTenants(),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <SupportAccessActions tenants={tenants.map((x) => ({ id: x.id, name: x.name }))} />
      <ul className="space-y-2">
        {requests.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border bg-card shadow-card p-3 text-sm">
            <p>
              <span className="font-medium">{r.tenantName}</span> · {t(`state.${r.status}`)}
              {r.active && r.expiresAt
                ? ` · ${t('until', { when: new Date(r.expiresAt).toLocaleString() })}`
                : ''}
            </p>
            <p className="text-muted-foreground">{r.reason}</p>
            <SupportAccessActions
              tenants={[]}
              pending={{
                id: r.id,
                canDecide: r.status === 'REQUESTED' && r.requestedBy !== me.user.id,
                active: r.active,
              }}
            />
            {r.active && r.requestedBy === me.user.id && (
              <Link
                href={`/admin/tenants/${r.tenantId}`}
                className="font-medium text-primary underline"
              >
                {t('open')}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

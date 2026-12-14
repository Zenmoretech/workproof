import type { Metadata } from 'next';
import { Briefcase, CheckCircle2, ListChecks, Receipt } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import type { PortalSummary } from '@/features/portal/types';
import { requirePortal } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Customer portal' };

/** The customer's home (spec §5 customer portal): what needs them, at a glance. */
export default async function PortalHome() {
  const me = await requirePortal();
  const t = await getTranslations('portal.home');
  const s = await serverGet<PortalSummary>('/portal/summary');
  const counts = s?.counts ?? {
    openJobs: 0,
    waitingApprovals: 0,
    unpaidInvoices: 0,
    openRequests: 0,
  };

  const tiles = [
    {
      href: '/portal/approvals',
      icon: CheckCircle2,
      label: t('waitingApprovals'),
      n: counts.waitingApprovals,
    },
    { href: '/portal/jobs', icon: Briefcase, label: t('openJobs'), n: counts.openJobs },
    {
      href: '/portal/invoices',
      icon: Receipt,
      label: t('unpaidInvoices'),
      n: counts.unpaidInvoices,
    },
    {
      href: '/portal/requests',
      icon: ListChecks,
      label: t('openRequests'),
      n: counts.openRequests,
    },
  ];

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title={t('title', { name: me.user.name })}
        description={t('description', {
          company: me.portal.companyName,
          customer: me.portal.customerName,
        })}
        actions={
          <a
            href="/portal/requests"
            className="inline-flex h-touch items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {t('newRequest')}
          </a>
        }
      />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(({ href, icon: Icon, label, n }) => (
          <li key={href}>
            <a
              href={href}
              className="flex items-center gap-4 rounded-xl border bg-card p-5 shadow-card transition-shadow hover:shadow-md"
            >
              <span
                aria-hidden
                className="grid size-11 place-items-center rounded-xl bg-accent text-primary"
              >
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block text-2xl font-bold tabular-nums">{n}</span>
                <span className="block text-sm text-muted-foreground">{label}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

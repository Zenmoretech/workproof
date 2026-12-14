import type { Metadata } from 'next';
import { Inbox } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatWhen } from '@/features/jobs/time';
import { RequestReply } from '@/features/portal/components/CompanyPortalParts';
import type { CustomerRequest } from '@/features/portal/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Customer requests' };

type Row = CustomerRequest & { customer: { id: string; name: string }; site: string | null };

const FILTERS = ['OPEN', 'CLOSED', 'DECLINED'] as const;

/** Service requests and support messages customers sent from the portal. */
export default async function CustomerRequestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('customerRequests');
  const locale = await getLocale();
  const sp = await searchParams;
  const status = FILTERS.find((f) => f === sp.status) ?? 'OPEN';
  const rows = (await serverGet<Row[]>(`/customer-requests?status=${status}`)) ?? [];
  const canReply = (me.membership?.permissions ?? []).includes('customer.update');
  const tz = me.activeTenant.timezone;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      <nav aria-label={t('filter')} className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <a
            key={f}
            href={`/app/requests?status=${f}`}
            aria-current={f === status ? 'page' : undefined}
            className={
              f === status
                ? 'rounded-full bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground'
                : 'rounded-full border bg-card px-3 py-1.5 text-sm hover:bg-muted'
            }
          >
            {t(`status.${f}`)}
          </a>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={Inbox} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 rounded-xl border bg-card p-5 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{r.subject}</p>
                  <p className="text-sm text-muted-foreground">
                    <a
                      href={`/app/customers/${r.customer.id}`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {r.customer.name}
                    </a>
                    {' · '}
                    {[
                      t(`kind.${r.kind}`),
                      r.site,
                      r.preferredDate ? t('preferred', { day: r.preferredDate }) : null,
                      formatWhen(r.createdAt, locale, tz),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                  {t(`status.${r.status}`)}
                </span>
              </div>
              <p className="whitespace-pre-line text-sm">{r.details}</p>
              {canReply ? (
                <RequestReply requestId={r.id} status={r.status} response={r.response} />
              ) : (
                r.response && <p className="rounded-lg bg-accent/60 p-3 text-sm">{r.response}</p>
              )}
              {r.kind === 'SERVICE' && r.status === 'OPEN' && (
                <a
                  href={`/app/jobs/new?customerId=${r.customer.id}`}
                  className="inline-block text-sm text-primary underline-offset-4 hover:underline"
                >
                  {t('createJob')}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

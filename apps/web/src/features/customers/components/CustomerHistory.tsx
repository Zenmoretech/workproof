import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

export interface CustomerHistoryData {
  jobs: {
    count: number;
    recent: { id: string; number: string; title: string; status: string }[];
  } | null;
  quotes: {
    count: number;
    recent: { id: string; number: string; status: string; total: string; currency: string }[];
  } | null;
  invoices: {
    count: number;
    outstanding: { currency: string; amount: string }[];
    recent: {
      id: string;
      number: string | null;
      status: string;
      total: string;
      balanceDue: string;
      currency: string;
    }[];
  } | null;
  payments: {
    recent: {
      id: string;
      amount: string;
      currency: string;
      method: string;
      paidAt: string;
      reversal: boolean;
      invoice: { id: string; number: string | null };
    }[];
  } | null;
  complaints: {
    recent: {
      id: string;
      kind: 'rejected' | 'question';
      comment: string | null;
      decidedAt: string | null;
      job: { id: string; number: string; title: string };
    }[];
  } | null;
}

function Part({
  title,
  count,
  more,
  children,
  empty,
}: {
  title: string;
  count?: number;
  more?: { href: string; label: string };
  children: ReactNode[];
  empty: string;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {title}
          {count !== undefined && <span className="ml-1 text-muted-foreground">({count})</span>}
        </h3>
        {more && (
          <Link href={more.href} className="text-xs font-medium text-primary underline">
            {more.label}
          </Link>
        )}
      </div>
      {children.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1 text-sm">{children}</ul>
      )}
    </div>
  );
}

/**
 * A customer's history (spec §6.3): jobs, quotes, invoices, payments and
 * complaints. Parts the person may not see are left out by the server.
 */
export async function CustomerHistory({
  customerId,
  history,
  locale,
  timeZone,
}: {
  customerId: string;
  history: CustomerHistoryData;
  locale: string;
  timeZone: string;
}) {
  const t = await getTranslations('customers.history');
  const tj = await getTranslations('status.job');
  const tf = await getTranslations('finance.status');
  const tm = await getTranslations('finance.method');
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { timeZone, dateStyle: 'medium' });

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-5"
      aria-label={t('title')}
    >
      <h2 className="text-base font-semibold">{t('title')}</h2>
      {history.invoices && history.invoices.outstanding.length > 0 && (
        <p className="text-sm" data-testid="customer-outstanding">
          {t('owes', {
            amount: history.invoices.outstanding.map((o) => `${o.amount} ${o.currency}`).join(', '),
          })}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {history.jobs && (
          <Part
            title={t('jobs')}
            count={history.jobs.count}
            empty={t('none')}
            more={{ href: `/app/jobs?customerId=${customerId}&status=all`, label: t('seeAll') }}
          >
            {history.jobs.recent.map((j) => (
              <li key={j.id}>
                <Link href={`/app/jobs/${j.id}`} className="underline-offset-4 hover:underline">
                  {j.number} {j.title}
                </Link>{' '}
                <span className="text-muted-foreground">· {tj(j.status)}</span>
              </li>
            ))}
          </Part>
        )}
        {history.quotes && (
          <Part title={t('quotes')} count={history.quotes.count} empty={t('none')}>
            {history.quotes.recent.map((q) => (
              <li key={q.id}>
                <Link href={`/app/quotes/${q.id}`} className="underline-offset-4 hover:underline">
                  {q.number}
                </Link>{' '}
                <span className="text-muted-foreground">
                  · {q.total} {q.currency} · {tf(q.status)}
                </span>
              </li>
            ))}
          </Part>
        )}
        {history.invoices && (
          <Part title={t('invoices')} count={history.invoices.count} empty={t('none')}>
            {history.invoices.recent.map((i) => (
              <li key={i.id}>
                <Link href={`/app/invoices/${i.id}`} className="underline-offset-4 hover:underline">
                  {i.number ?? t('draft')}
                </Link>{' '}
                <span className="text-muted-foreground">
                  · {i.total} {i.currency} · {tf(i.status)}
                </span>
              </li>
            ))}
          </Part>
        )}
        {history.payments && (
          <Part title={t('payments')} empty={t('none')}>
            {history.payments.recent.map((p) => (
              <li key={p.id}>
                {p.amount} {p.currency} · {tm(p.method)} · {date(p.paidAt)}
                {p.reversal && <span className="text-muted-foreground"> · {t('reversal')}</span>}
              </li>
            ))}
          </Part>
        )}
        {history.complaints && (
          <Part title={t('complaints')} empty={t('none')}>
            {history.complaints.recent.map((c) => (
              <li key={c.id} className="space-y-0.5">
                <p>
                  <span className="font-medium">
                    {c.kind === 'rejected' ? t('rejected') : t('question')}
                  </span>{' '}
                  ·{' '}
                  <Link
                    href={`/app/jobs/${c.job.id}/approval`}
                    className="underline-offset-4 hover:underline"
                  >
                    {c.job.number} {c.job.title}
                  </Link>
                  {c.decidedAt && (
                    <span className="text-muted-foreground"> · {date(c.decidedAt)}</span>
                  )}
                </p>
                {c.comment && <p className="text-muted-foreground">“{c.comment}”</p>}
              </li>
            ))}
          </Part>
        )}
      </div>
    </section>
  );
}

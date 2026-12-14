import { useTranslations } from 'next-intl';
import { formatWhen } from '@/features/jobs/time';
import type { CustomerRequest } from '../types';

/** The customer's requests or messages with the company's replies, newest first. */
export function RequestList({
  requests,
  locale,
  timeZone,
}: {
  requests: CustomerRequest[];
  locale: string;
  timeZone: string;
}) {
  const t = useTranslations('portal.requests');
  if (requests.length === 0) return <p className="text-sm text-muted-foreground">{t('none')}</p>;
  return (
    <ul className="space-y-3">
      {requests.map((r) => (
        <li key={r.id} className="space-y-2 rounded-xl border bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{r.subject}</p>
              <p className="text-sm text-muted-foreground">
                {[
                  formatWhen(r.createdAt, locale, timeZone),
                  r.preferredDate ? t('preferred', { day: r.preferredDate }) : null,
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
          {r.response && (
            <div className="rounded-lg bg-accent/60 p-3 text-sm">
              <p className="font-medium">{t('reply')}</p>
              <p className="whitespace-pre-line">{r.response}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

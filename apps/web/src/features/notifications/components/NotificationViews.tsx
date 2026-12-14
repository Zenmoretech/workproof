'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import { formatWhen } from '@/features/jobs/time';
import type { AppNotification } from '@/features/jobs/types';

/** The signed-in person's in-app notifications (spec F9), newest first. */
export function NotificationList({
  items: initial,
  jobBase,
  timeZone,
}: {
  items: AppNotification[];
  /** "/app/jobs" or "/staff/jobs": where a job opens on this surface. */
  jobBase: string;
  timeZone: string;
}) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const hydrated = useHydrated();
  const [items, setItems] = useState(initial);

  async function read(id: string) {
    await api.post(`/notifications/${id}/read`).catch(() => undefined);
    setItems((l) => l.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }

  if (items.length === 0)
    return <EmptyState icon={Bell} title={t('emptyTitle')} body={t('emptyBody')} />;

  return (
    <div className="space-y-3">
      {items.some((n) => !n.read) && (
        <Button
          variant="outline"
          disabled={!hydrated}
          onClick={async () => {
            await api.post('/notifications/read-all').catch(() => undefined);
            setItems((l) => l.map((n) => ({ ...n, read: true })));
          }}
        >
          {t('readAll')}
        </Button>
      )}
      <ul className="divide-y rounded-xl border bg-card shadow-card">
        {items.map((n) => {
          const p = n.payload;
          const job = p.jobNumber ? `J-${p.jobNumber} ${p.title ?? ''}`.trim() : '';
          const text = t.has(`event.${n.eventType}`)
            ? t(`event.${n.eventType}`, {
                job,
                name: p.actorName ?? t('someone'),
                reason: p.reason ?? '',
                title: p.title ?? '',
              })
            : n.eventType;
          return (
            <li
              key={n.id}
              className={n.read ? 'p-4' : 'bg-accent/50 p-4'}
              data-testid="notification"
            >
              <div className="flex items-start gap-3">
                {!n.read && (
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
                    {/* A plain span may not carry a label: the word is read instead. */}
                    <span className="sr-only">{t('unread')}</span>
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {p.jobId ? (
                    <Link
                      href={`${jobBase}/${p.jobId}`}
                      onClick={() => void read(n.id)}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {text}
                    </Link>
                  ) : p.link?.startsWith('/app/') && jobBase.startsWith('/app') ? (
                    <Link
                      href={p.link}
                      onClick={() => void read(n.id)}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {text}
                    </Link>
                  ) : (
                    <p className="font-medium">{text}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    <time dateTime={n.createdAt}>{formatWhen(n.createdAt, locale, timeZone)}</time>
                  </p>
                </div>
                {!n.read && (
                  <Button
                    variant="ghost"
                    className="h-9 text-xs"
                    disabled={!hydrated}
                    onClick={() => void read(n.id)}
                  >
                    {t('markRead')}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Channel = 'IN_APP' | 'EMAIL' | 'PUSH';

export interface PreferenceRow {
  eventType: string;
  recipients: string;
  channels: { channel: Channel; enabled: boolean }[];
}

/** Per-person settings: which events reach them, in the app and by email (spec F9). */
export function NotificationPreferences({
  preferences: initial,
}: {
  preferences: PreferenceRow[];
}) {
  const t = useTranslations('notifications');
  const hydrated = useHydrated();
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function toggle(eventType: string, channel: Channel, enabled: boolean) {
    setError(null);
    setSaved(false);
    try {
      setPrefs(
        await api.put<PreferenceRow[]>('/notifications/preferences', {
          preferences: [{ eventType, channel, enabled }],
        }),
      );
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      {saved && <Alert tone="success" title={t('saved')} />}
      <table className="w-full text-sm">
        <caption className="sr-only">{t('prefsCaption')}</caption>
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="py-2 pr-2 font-medium">
              {t('eventColumn')}
            </th>
            {(prefs[0]?.channels ?? []).map((c) => (
              <th key={c.channel} scope="col" className="px-2 py-2 text-center font-medium">
                {t(`channel.${c.channel}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {prefs.map((p) => (
            <tr key={p.eventType} className="border-b">
              <th scope="row" className="py-2 pr-2 text-left font-normal">
                {t.has(`eventName.${p.eventType}`) ? t(`eventName.${p.eventType}`) : p.eventType}
              </th>
              {p.channels.map((c) => (
                <td key={c.channel} className="px-2 py-2 text-center">
                  <input
                    type="checkbox"
                    className="size-5"
                    disabled={!hydrated}
                    checked={c.enabled}
                    aria-label={t('toggle', {
                      event: t.has(`eventName.${p.eventType}`)
                        ? t(`eventName.${p.eventType}`)
                        : p.eventType,
                      channel: t(`channel.${c.channel}`),
                    })}
                    onChange={(e) => void toggle(p.eventType, c.channel, e.target.checked)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

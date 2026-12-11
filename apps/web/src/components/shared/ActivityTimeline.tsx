import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { describeEvents } from '@/features/activity/describe';
import type { ActivityEvent } from '@/features/activity/types';
import { ActivityEntry } from '@/features/activity/components/ActivityEntry';
import { getMe } from '@/lib/session';

/**
 * Activity timeline shown on every detail page (spec §5, F4). Newest first.
 * `fullLogHref` links to the record's full history in Settings → Activity log,
 * for people allowed to open it.
 */
export async function ActivityTimeline({
  events = [],
  fullLogHref,
}: {
  events?: ActivityEvent[];
  fullLogHref?: string;
}) {
  const t = await getTranslations('record');
  const tA = await getTranslations('activity');
  const me = await getMe();
  const views = await describeEvents(events, me?.activeTenant?.timezone ?? 'UTC');

  return (
    <section
      aria-labelledby="activity-heading"
      className="rounded-xl border bg-card shadow-card p-4"
    >
      <h2 id="activity-heading" className="text-sm font-semibold">
        {t('activity')}
      </h2>
      {views.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t('noActivity')}</p>
      ) : (
        <ol className="mt-3 space-y-4 border-l pl-4">
          {views.map((v) => (
            <ActivityEntry key={v.id} view={v} compact />
          ))}
        </ol>
      )}
      {fullLogHref && views.length > 0 && (
        <Link
          href={fullLogHref}
          className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {tA('fullLog')}
        </Link>
      )}
    </section>
  );
}

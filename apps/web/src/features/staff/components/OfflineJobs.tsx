'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { getAll } from '@/offline/db';
import type { QueueItem } from '@/offline/queue';
import type { Job } from '@/features/jobs/types';

interface Snapshot {
  key: string;
  savedAt: string;
  data: Job[];
}

/**
 * The offline page's content (spec §18, AC-12): the jobs saved on this phone,
 * with their instructions and site details, and every change still waiting to
 * be sent. Read straight from the device; nothing here needs the network.
 */
export function OfflineJobs() {
  const t = useTranslations('offlinePage');
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<QueueItem[]>([]);

  useEffect(() => {
    if (typeof indexedDB === 'undefined') return;
    void (async () => {
      const snaps = await getAll<Snapshot>('snapshots').catch(() => []);
      const mine = snaps.find((s) => s.key.endsWith(':my-jobs'));
      setJobs(mine?.data ?? []);
      setSavedAt(mine?.savedAt ?? null);
      setWaiting(await getAll<QueueItem>('queue').catch(() => []));
    })();
  }, []);

  if (jobs === null) return null;
  return (
    <div className="mt-8 space-y-4 text-left">
      {waiting.length > 0 && (
        <section
          aria-labelledby="waiting-heading"
          className="rounded-xl border border-warning/50 bg-warning/10 p-3"
        >
          <h2 id="waiting-heading" className="text-sm font-semibold">
            {t('waiting', { count: waiting.length })}
          </h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {waiting.map((w) => (
              <li key={w.id}>
                {w.label}
                {w.status === 'failed' && ` – ${t('failed')}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="saved-heading">
        <h2 id="saved-heading" className="text-sm font-semibold">
          {t('savedJobs')}
        </h2>
        {savedAt && (
          <p className="text-xs text-muted-foreground">
            {t('savedAt', { when: new Date(savedAt).toLocaleString() })}
          </p>
        )}
        {jobs.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{t('noSavedJobs')}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {jobs.map((j) => (
              <li key={j.id} className="rounded-xl border bg-card shadow-card p-3 text-sm">
                <p className="font-medium">
                  {j.number} · {j.title}
                </p>
                <p className="text-muted-foreground">
                  {j.customer.name}
                  {j.site ? ` · ${j.site.address}` : ''}
                </p>
                {j.site?.accessNotes && <p>{j.site.accessNotes}</p>}
                {j.instructions && <p className="mt-1 whitespace-pre-wrap">{j.instructions}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

'use client';

import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Live updates (spec §11 realtime job status and dispatch). The API sends only
 * "this job changed"; the page then offers to show the latest version. It does
 * not reload by itself, so nothing the person is typing is lost.
 * With `jobId`, only changes to that job (and approvals) count.
 */
export function LiveChanges({ jobId }: { jobId?: string }) {
  const t = useTranslations('live');
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/events');
    const onChange = (e: MessageEvent<string>) => {
      try {
        const ev = JSON.parse(e.data) as { type: string; id?: string };
        if (!jobId || ev.id === jobId || ev.type === 'approval') setChanged(true);
      } catch {
        // ignore malformed events
      }
    };
    source.addEventListener('change', onChange as EventListener);
    return () => {
      source.removeEventListener('change', onChange as EventListener);
      source.close();
    };
  }, [jobId]);

  if (!changed) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm"
      data-testid="live-changes"
    >
      <span>{t(jobId ? 'jobChanged' : 'listChanged')}</span>
      <Button variant="outline" className="h-9" onClick={() => window.location.reload()}>
        <RefreshCw aria-hidden className="size-4" />
        {t('show')}
      </Button>
    </div>
  );
}

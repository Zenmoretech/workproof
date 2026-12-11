'use client';

import { AlertTriangle, CloudUpload, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { discard, retry, type QueueItem } from '@/offline/queue';
import { useOfflineQueue } from '@/offline/sync';

/**
 * The staff app's offline and sync state (spec §6.6, AC-12): always visible
 * while offline or while anything waits, and every failed change stays listed
 * with its reason until the person retries or deliberately discards it.
 */
export function SyncStatus({ userId }: { userId: string }) {
  const t = useTranslations('sync');
  const { online, waiting, failed, uploads, queue } = useOfflineQueue(userId);
  const [toDiscard, setToDiscard] = useState<QueueItem | null>(null);

  const uploading = queue.filter((i) => i.kind === 'upload' && i.status === 'pending');

  return (
    <div className="space-y-2" data-testid="sync-status">
      {!online && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm"
        >
          <WifiOff aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{waiting > 0 ? t('offlineWaiting', { count: waiting }) : t('offline')}</span>
        </div>
      )}
      {online && waiting > 0 && (
        <div role="status" className="flex items-start gap-2 border-b bg-accent px-4 py-2 text-sm">
          <CloudUpload aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p>{t('sending', { count: waiting })}</p>
            {uploading.map((u) => (
              <div key={u.id} className="mt-1">
                <p className="truncate text-xs">{u.label}</p>
                <progress
                  className="h-1.5 w-full"
                  max={1}
                  value={uploads[u.id] ?? 0}
                  aria-label={t('uploadProgress', { name: u.label })}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      {failed.length > 0 && (
        <div
          role="alert"
          className="mx-4 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <p className="flex items-center gap-2 font-medium text-destructive">
            <AlertTriangle aria-hidden className="size-4" />
            {t('failedTitle', { count: failed.length })}
          </p>
          <ul className="mt-2 space-y-2">
            {failed.map((f) => (
              <li
                key={f.id}
                className="rounded-md border bg-background p-2"
                data-testid="sync-failed"
              >
                <p className="font-medium">{f.label}</p>
                <p className="text-xs text-muted-foreground">{f.error}</p>
                <div className="mt-2 flex gap-2">
                  <Button
                    variant="outline"
                    className="h-9"
                    onClick={() => void retry(userId, f.id)}
                  >
                    {t('retry')}
                  </Button>
                  <Button variant="outline" className="h-9" onClick={() => setToDiscard(f)}>
                    {t('discard')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ConfirmDialog
        open={toDiscard !== null}
        title={t('discardTitle')}
        body={t('discardBody', { name: toDiscard?.label ?? '' })}
        confirmLabel={t('discard')}
        onCancel={() => setToDiscard(null)}
        onConfirm={() => {
          if (toDiscard) void discard(userId, toDiscard.id);
          setToDiscard(null);
        }}
      />
    </div>
  );
}

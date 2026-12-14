'use client';

import { FileText, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import { PhotoCheck } from '@/features/ai/components/PhotoCheck';
import { formatWhen } from '@/features/jobs/time';
import type { Evidence } from '@/features/jobs/types';

/**
 * A job's evidence (spec §6.7, §8, AC-06). Each file shows what the server knows
 * (who uploaded it, when the server received it, its SHA-256) apart from what
 * the device claimed (capture time, camera or gallery), which is labelled as
 * unverified. Visibility changes and deletions are recorded on the job's timeline.
 */
export function EvidenceGallery({
  jobId,
  evidence: initial,
  timeZone,
  canChangeVisibility,
  canRequestDeletion,
  canDecideDeletion,
  aiPhotoCheck = false,
}: {
  jobId: string;
  evidence: Evidence[];
  timeZone: string;
  canChangeVisibility: boolean;
  canRequestDeletion: boolean;
  canDecideDeletion: boolean;
  /** Offer the AI photo quality check (spec §16) to inspectors. */
  aiPhotoCheck?: boolean;
}) {
  const t = useTranslations('evidence');
  const tType = useTranslations('evidence.type');
  const locale = useLocale();
  const hydrated = useHydrated();
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const reasonId = useId();

  async function act(fn: () => Promise<Evidence | Evidence[]>) {
    setError(null);
    try {
      const res = await fn();
      if (Array.isArray(res)) setItems(res);
      else setItems((list) => list.map((e) => (e.id === res.id ? res : e)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    }
  }

  if (items.length === 0) {
    return <EmptyState icon={FileText} title={t('emptyTitle')} body={t('emptyBody')} />;
  }

  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      <ul className="grid gap-4 sm:grid-cols-2">
        {items.map((e) => (
          <li
            key={e.id}
            className="overflow-hidden rounded-xl border bg-card shadow-card"
            data-testid="evidence-item"
          >
            {e.url && e.mediaType.startsWith('image/') && (
              // The small preview loads fast on a phone; the original opens on tap.
              <a href={e.url} target="_blank" rel="noopener noreferrer" className="block">
                <img
                  src={e.thumbnailUrl ?? e.url}
                  alt={e.caption ?? t('photoAlt', { type: tType(e.evidenceType) })}
                  loading="lazy"
                  className="aspect-video w-full bg-muted object-cover"
                />
              </a>
            )}
            {e.url && e.mediaType.startsWith('video/') && (
              <video
                src={e.url}
                controls
                preload="metadata"
                className="aspect-video w-full bg-muted"
              />
            )}
            {e.url && e.mediaType === 'application/pdf' && (
              <a
                href={e.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex aspect-video items-center justify-center gap-2 bg-muted text-sm font-medium underline"
              >
                <FileText aria-hidden className="size-5" />
                {e.fileName}
              </a>
            )}
            <div className="space-y-2 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
                  {tType(e.evidenceType)}
                </span>
                <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
                  {t(e.visibility === 'CUSTOMER_VISIBLE' ? 'customerVisible' : 'internal')}
                </span>
              </div>
              {e.caption && <p>{e.caption}</p>}
              <div className="rounded-md bg-success/10 p-2 text-xs">
                <p className="flex items-center gap-1 font-medium">
                  <ShieldCheck aria-hidden className="size-4" />
                  {t('recorded')}
                </p>
                <p>
                  {t('receivedBy', {
                    name: e.uploadedBy.name ?? t('someone'),
                    when: formatWhen(e.receivedAt, locale, timeZone) ?? '',
                  })}
                </p>
                <p className="break-all" title={e.sha256Hash ?? ''}>
                  {t('fingerprint', { hash: e.sha256Hash?.slice(0, 16) ?? '' })}
                </p>
                <p data-testid="scan-status">{t(`scan.${e.scanStatus}`)}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('deviceSaid', {
                  when: formatWhen(e.deviceReported.capturedAt, locale, timeZone) ?? t('unknown'),
                  source: t(`source.${e.deviceReported.source}`),
                })}
              </p>
              {e.deviceReported.location && (
                <p className="text-xs text-muted-foreground" data-testid="device-location">
                  {t('deviceLocation', {
                    lat: e.deviceReported.location.latitude.toFixed(5),
                    lng: e.deviceReported.location.longitude.toFixed(5),
                    accuracy: e.deviceReported.location.accuracyM ?? '?',
                  })}{' '}
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${e.deviceReported.location.latitude}&mlon=${e.deviceReported.location.longitude}#map=17/${e.deviceReported.location.latitude}/${e.deviceReported.location.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t('openMap')}
                  </a>
                </p>
              )}
              {e.deletionRequest && (
                <Alert
                  tone="warning"
                  title={t('deletionRequested', {
                    name: e.deletionRequest.by?.name ?? t('someone'),
                    reason: e.deletionRequest.reason ?? '',
                  })}
                />
              )}
              {aiPhotoCheck && e.mediaType.startsWith('image/') && (
                <PhotoCheck jobId={jobId} evidenceId={e.id} />
              )}
              <div className="flex flex-wrap gap-2">
                {canChangeVisibility && (
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={!hydrated}
                    onClick={() =>
                      void act(() =>
                        api.patch<Evidence>(`/jobs/${jobId}/evidence/${e.id}`, {
                          visibility:
                            e.visibility === 'CUSTOMER_VISIBLE' ? 'INTERNAL' : 'CUSTOMER_VISIBLE',
                        }),
                      )
                    }
                  >
                    {t(e.visibility === 'CUSTOMER_VISIBLE' ? 'makeInternal' : 'showCustomer')}
                  </Button>
                )}
                {canRequestDeletion && !e.deletionRequest && (
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={!hydrated}
                    onClick={() => setAsking(e.id)}
                  >
                    {t('requestDeletion')}
                  </Button>
                )}
                {canDecideDeletion && e.deletionRequest && (
                  <>
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() =>
                        void act(() =>
                          api.post<Evidence[]>(
                            `/jobs/${jobId}/evidence/${e.id}/deletion-decision`,
                            { approve: true },
                          ),
                        )
                      }
                    >
                      {t('approveDeletion')}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() =>
                        void act(() =>
                          api.post<Evidence[]>(
                            `/jobs/${jobId}/evidence/${e.id}/deletion-decision`,
                            { approve: false },
                          ),
                        )
                      }
                    >
                      {t('keepFile')}
                    </Button>
                  </>
                )}
              </div>
              {asking === e.id && (
                <form
                  className="space-y-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    const reason = String(
                      new FormData(ev.currentTarget).get('reason') ?? '',
                    ).trim();
                    void act(() =>
                      api.post<Evidence>(`/jobs/${jobId}/evidence/${e.id}/deletion-request`, {
                        reason,
                      }),
                    ).then(() => setAsking(null));
                  }}
                >
                  <label htmlFor={`${reasonId}-${e.id}`} className="text-sm font-medium">
                    {t('deletionReason')}
                  </label>
                  <textarea
                    id={`${reasonId}-${e.id}`}
                    name="reason"
                    required
                    minLength={3}
                    rows={2}
                    className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
                  />
                  <div className="flex gap-2">
                    <Button type="submit" className="h-9">
                      {t('sendRequest')}
                    </Button>
                    <Button variant="outline" className="h-9" onClick={() => setAsking(null)}>
                      {t('cancel')}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

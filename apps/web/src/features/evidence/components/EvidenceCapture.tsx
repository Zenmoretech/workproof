'use client';

import { Camera, FolderOpen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import {
  EVIDENCE_TYPES,
  EVIDENCE_UPLOAD_POLICY,
  checkUpload,
  type EvidenceType,
} from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { queueUpload } from '@/offline/queue';

const ACCEPT = Object.keys(EVIDENCE_UPLOAD_POLICY.types).join(',');

interface Place {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
}

/** Where the device says it is, read once, only when a photo is saved (never tracked). */
function currentPlace(): Promise<Place | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: Math.round(p.coords.latitude * 1e6) / 1e6,
          longitude: Math.round(p.coords.longitude * 1e6) / 1e6,
          accuracyM: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    ),
  );
}

/**
 * Capture evidence (spec §5, §6.6, §6.7): camera or file picker, type, caption,
 * visibility. The file is kept on the device and uploaded by the offline queue,
 * which shows progress and retries when the signal comes back (AC-05).
 * Whether it came from the camera or the gallery is recorded only as the device's
 * claim, never as proof.
 */
export function EvidenceCapture({
  job,
  userId,
  checklistItemId,
  canChooseVisibility,
}: {
  job: {
    id: string;
    number: string;
    jobType?: { locationCapture?: 'OFF' | 'OPTIONAL' | 'REQUIRED' } | null;
  };
  userId: string;
  checklistItemId?: string;
  /** Managers decide what the customer sees; staff uploads start internal. */
  canChooseVisibility: boolean;
}) {
  const t = useTranslations('evidence.capture');
  const tType = useTranslations('evidence.type');
  const hydrated = useHydrated();
  const id = useId();
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<'CAMERA' | 'GALLERY'>('GALLERY');
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState(false);
  // Location only where the job type asks for it (spec §8, §19: no tracking by default).
  const locationMode = job.jobType?.locationCapture ?? 'OFF';
  const [shareLocation, setShareLocation] = useState(locationMode === 'REQUIRED');
  const [noLocation, setNoLocation] = useState(false);

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function pick(f: File | undefined, from: 'CAMERA' | 'GALLERY') {
    if (!f) return;
    const issue = checkUpload(
      { fileName: f.name, mimeType: f.type, sizeBytes: f.size },
      EVIDENCE_UPLOAD_POLICY,
    );
    setProblem(issue);
    setFile(issue ? null : f);
    setSource(from);
  }

  async function save(form: HTMLFormElement) {
    if (!file) return;
    setBusy(true);
    setNoLocation(false);
    const f = new FormData(form);
    const caption = String(f.get('caption') ?? '').trim();
    const place = locationMode !== 'OFF' && shareLocation ? await currentPlace() : null;
    if (locationMode === 'REQUIRED' && !place) {
      setNoLocation(true);
      setBusy(false);
      return;
    }
    await queueUpload(
      {
        userId,
        label: t('label', { name: file.name, job: job.number }),
        jobId: job.id,
        fileName: file.name,
        mediaType: file.type,
        sizeBytes: file.size,
        details: {
          evidenceType: f.get('evidenceType') as EvidenceType,
          visibility: canChooseVisibility ? f.get('visibility') : 'INTERNAL',
          caption: caption || null,
          checklistItemId: checklistItemId ?? null,
          captureSource: source,
          // The device's clock: shown as reported by the device, never trusted.
          clientCapturedAt: new Date(file.lastModified || Date.now()).toISOString(),
          ...(place ? { location: place } : {}),
        },
      },
      file,
    );
    setBusy(false);
    setFile(null);
    setSaved((n) => n + 1);
    form.reset();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(e.currentTarget);
      }}
    >
      {saved > 0 && <Alert tone="success" title={t('saved', { count: saved })} />}
      {problem && <Alert tone="error" title={t(`problem.${problem}`)} />}
      {noLocation && <Alert tone="error" title={t('location.denied')} />}
      {locationMode !== 'OFF' && (
        <div
          className="space-y-2 rounded-xl border bg-muted/40 p-3 text-sm"
          data-testid="location-notice"
        >
          <p>
            {t(locationMode === 'REQUIRED' ? 'location.requiredNotice' : 'location.optionalNotice')}
          </p>
          {locationMode === 'OPTIONAL' && (
            <label className="flex min-h-touch items-center gap-2">
              <input
                type="checkbox"
                className="size-5"
                checked={shareLocation}
                onChange={(e) => setShareLocation(e.target.checked)}
              />
              {t('location.share')}
            </label>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Button
          type="button"
          className="min-h-20 flex-col"
          disabled={!hydrated}
          onClick={() => cameraRef.current?.click()}
        >
          <Camera aria-hidden className="size-6" />
          {t('takePhoto')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-20 flex-col"
          disabled={!hydrated}
          onClick={() => fileRef.current?.click()}
        >
          <FolderOpen aria-hidden className="size-6" />
          {t('chooseFile')}
        </Button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*,video/*"
          capture="environment"
          // Opened by the buttons above; hidden from everyone, including screen readers.
          hidden
          onChange={(e) => pick(e.target.files?.[0], 'CAMERA')}
        />
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          // Opened by the buttons above; hidden from everyone, including screen readers.
          hidden
          data-testid="evidence-file"
          onChange={(e) => pick(e.target.files?.[0], 'GALLERY')}
        />
      </div>

      {file && (
        <div className="space-y-3 rounded-xl border bg-card shadow-card p-3">
          {preview ? (
            <img
              src={preview}
              alt={t('preview')}
              className="max-h-60 w-full rounded-md object-contain"
            />
          ) : (
            <p className="text-sm">{file.name}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {t(source === 'CAMERA' ? 'fromCamera' : 'fromFile')}
          </p>
          <div className="space-y-1">
            <label htmlFor={`${id}-type`} className="text-sm font-medium">
              {t('type')}
            </label>
            <select
              id={`${id}-type`}
              name="evidenceType"
              defaultValue="AFTER"
              className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
            >
              {EVIDENCE_TYPES.map((x) => (
                <option key={x} value={x}>
                  {tType(x)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-caption`} className="text-sm font-medium">
              {t('caption')}
            </label>
            <input
              id={`${id}-caption`}
              name="caption"
              maxLength={500}
              className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
            />
          </div>
          {canChooseVisibility && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">{t('visibility')}</legend>
              <label className="flex min-h-touch items-center gap-2 text-sm">
                <input type="radio" name="visibility" value="INTERNAL" defaultChecked />{' '}
                {t('internal')}
              </label>
              <label className="flex min-h-touch items-center gap-2 text-sm">
                <input type="radio" name="visibility" value="CUSTOMER_VISIBLE" />{' '}
                {t('customerVisible')}
              </label>
            </fieldset>
          )}
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('upload')}
          </Button>
        </div>
      )}
    </form>
  );
}

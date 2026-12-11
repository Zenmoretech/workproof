import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Capture evidence' };

/** Capture evidence, step 1: choose the job (tap 2 from staff home, spec §5). */
export default async function CapturePickJobPage() {
  await requireSession();
  const t = await getTranslations('staff');
  const jobs =
    (await serverGet<JobSummary[]>(
      '/jobs?mine=true&status=ACCEPTED,IN_PROGRESS,ON_HOLD,REWORK_REQUIRED&limit=50',
    )) ?? [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t('captureEvidence')}</h1>
      <p className="text-sm text-muted-foreground">{t('pickJob')}</p>
      {jobs.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('noWorkingJobs')}
        </p>
      ) : (
        <ul className="space-y-2">
          {jobs.map((j) => (
            <li key={j.id}>
              <Link
                href={`/staff/jobs/${j.id}/capture`}
                className="block rounded-xl border bg-card shadow-card p-4 hover:bg-muted/50"
              >
                <p className="font-medium">
                  <span className="text-muted-foreground">{j.number}</span> {j.title}
                </p>
                <p className="text-sm text-muted-foreground">{j.customer.name}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';

/**
 * "Copy job" (spec §6.4 duplicate job): a new draft with the same customer, site,
 * type, instructions and tasks, but no date or people, opened straight away.
 */
export function CopyJobButton({ jobId }: { jobId: string }) {
  const t = useTranslations('jobs.copy');
  const hydrated = useHydrated();
  const { busy, formError, run } = useApiForm();

  function copy() {
    void run(async () => {
      const job = await api.post<{ id: string }>(`/jobs/${jobId}/duplicate`);
      window.location.assign(`/app/jobs/${job.id}`);
    });
  }

  return (
    <div className="space-y-2">
      {formError && <Alert tone="error" title={formError} />}
      <Button
        variant="outline"
        onClick={copy}
        disabled={!hydrated || busy}
        aria-busy={busy}
        data-testid="copy-job"
      >
        {t('button')}
      </Button>
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
    </div>
  );
}

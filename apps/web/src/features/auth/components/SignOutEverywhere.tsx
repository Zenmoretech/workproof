'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { forgetPushOnThisDevice } from '@/features/notifications/push';

/** For a lost phone or a password someone else may know (spec §14 suspected compromise). */
export function SignOutEverywhere() {
  const t = useTranslations('account.everywhere');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    await forgetPushOnThisDevice();
    await api.post('/auth/logout-all').catch(() => undefined);
    router.replace('/login');
    router.refresh();
  }

  return (
    <section
      aria-labelledby="everywhere-heading"
      className="max-w-xl space-y-3 rounded-xl border bg-card shadow-card p-5"
    >
      <h2 id="everywhere-heading" className="text-base font-semibold">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('body')}</p>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t('button')}
      </Button>
      <ConfirmDialog
        open={open}
        title={t('confirmTitle')}
        body={t('confirmBody')}
        confirmLabel={t('button')}
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </section>
  );
}

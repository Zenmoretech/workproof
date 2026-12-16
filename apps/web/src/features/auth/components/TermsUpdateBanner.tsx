'use client';

import { FileText } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { api } from '@/lib/api-client';

/**
 * Shown when the Terms of Service or Privacy Policy changed since the person
 * last accepted them. Accepting records the new versions (legal_acceptances).
 */
export function TermsUpdateBanner() {
  const t = useTranslations('account');
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');

  return (
    <div
      role="status"
      data-testid="terms-update"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-primary/30 bg-primary/5 px-4 py-2 text-sm md:px-8"
    >
      <FileText aria-hidden className="size-4 shrink-0" />
      <span>
        {t.rich('termsUpdated', {
          terms: (chunks) => (
            <Link href="/legal/terms" className="underline" target="_blank">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/legal/privacy" className="underline" target="_blank">
              {chunks}
            </Link>
          ),
        })}
      </span>
      {state === 'error' && <span className="text-destructive">{t('termsAcceptFailed')}</span>}
      <button
        type="button"
        className="font-medium text-primary underline disabled:opacity-50"
        disabled={state === 'saving'}
        onClick={() => {
          setState('saving');
          api
            .post('/auth/accept-terms', { accept: true })
            .then(() => router.refresh())
            .catch(() => setState('error'));
        }}
      >
        {t('termsAccept')}
      </button>
    </div>
  );
}

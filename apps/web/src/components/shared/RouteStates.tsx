'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { reportError } from '@/lib/error-reporting';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

/** Shown by each surface's loading.tsx while a page's data loads. */
export function RouteLoading() {
  const t = useTranslations('states');
  return <LoadingState label={t('loading')} />;
}

/**
 * Shown by each surface's error.tsx when a page fails. The digest is the
 * reference Next.js logs on the server, so support can find the real error.
 */
export function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Reported to Sentry when configured (spec §20). Never show the raw message to users.
    console.error(error);
    reportError(error, {
      tags: { area: 'page', digest: error.digest },
      request: { url: window.location.pathname },
    });
  }, [error]);

  return <ErrorState reference={error.digest} onRetry={reset} />;
}

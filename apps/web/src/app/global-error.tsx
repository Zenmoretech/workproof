'use client';

import { useEffect } from 'react';
import { reportError } from '@/lib/error-reporting';

/**
 * Last-resort error page, used only when the root layout itself fails (so no
 * translations or styles are available). Each surface's own error.tsx handles
 * everything else. The error is reported when monitoring is configured (spec §20).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
    reportError(error, {
      level: 'fatal',
      tags: { area: 'root-layout', digest: error.digest },
      request: { url: window.location.pathname },
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{ fontFamily: 'system-ui, sans-serif', padding: '3rem 1.5rem', textAlign: 'center' }}
      >
        <h1 style={{ fontSize: '1.25rem' }}>Something went wrong</h1>
        <p>Please try again. If it keeps happening, contact support.</p>
        {error.digest ? (
          <p style={{ color: '#555', fontSize: '0.875rem' }}>Reference: {error.digest}</p>
        ) : null}
        <button type="button" onClick={reset} style={{ marginTop: '1rem', padding: '0.5rem 1rem' }}>
          Try again
        </button>
      </body>
    </html>
  );
}

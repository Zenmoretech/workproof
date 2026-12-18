'use client';

import { useEffect } from 'react';
import { ApiError } from '@/lib/api-client';
import { errorReportingEnabled, reportError } from '@/lib/error-reporting';

/**
 * Reports browser errors that no error page catches, such as a failing click
 * handler (spec §20). Errors from other sites' scripts (browser extensions) and
 * expected API answers (validation, permissions, offline) are ignored.
 */
export function BrowserErrorReporting() {
  useEffect(() => {
    if (!errorReportingEnabled) return;
    const route = () => ({ url: window.location.pathname });
    const onError = (e: ErrorEvent) => {
      if (!e.filename?.startsWith(window.location.origin)) return;
      reportError(e.error ?? e.message, { tags: { area: 'browser' }, request: route() });
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof Error)) return;
      if (e.reason instanceof ApiError && e.reason.status < 500) return;
      reportError(e.reason, { tags: { area: 'browser-promise' }, request: route() });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}

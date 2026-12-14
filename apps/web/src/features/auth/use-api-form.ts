'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';

/**
 * Shared submit state for API-backed forms: busy flag, a form-level error and
 * translated field errors from the API's VALIDATION_ERROR details.
 */
export function useApiForm() {
  const t = useTranslations('errors');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Translate an issue code (e.g. "password_too_common"), falling back to the API message. */
  const issueText = (issue: string, fallback?: string) =>
    t.has(issue) ? t(issue) : (fallback ?? t('generic'));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = err.fieldErrors();
        setFieldErrors(
          Object.fromEntries(Object.entries(fields).map(([f, i]) => [f, issueText(i)])),
        );
        if (Object.keys(fields).length === 0 || err.code !== 'VALIDATION_ERROR') {
          // Plan limits (spec F16) come with a reason code the page can say in the person's language.
          const plan = fields.plan;
          setFormError(plan && t.has(plan) ? t(plan) : err.message);
        }
      } else {
        setFormError(t('generic'));
      }
    } finally {
      setBusy(false);
    }
  }

  return { busy, formError, fieldErrors, run, setFieldErrors };
}

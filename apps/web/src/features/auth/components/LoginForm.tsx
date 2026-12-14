'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { useApiForm } from '../use-api-form';

interface MeLike {
  membership: { role: { key: string } } | null;
  portal?: { customerId: string } | null;
}

/**
 * Only paths on this site: "/x" yes; "//evil.com", "/\evil.com" (browsers read the
 * backslash as a slash), "https://..." and spaces or control characters no.
 */
export function isSafeNext(next: string | null): next is string {
  // eslint-disable-next-line no-control-regex
  return !!next && /^\/(?![/\\])/.test(next) && !/[\\\u0000- \u007f]/.test(next);
}

/** Where to go after sign-in: the page they asked for, else their home. */
export function afterSignIn(me: MeLike, next: string | null) {
  // Customers only have the portal, wherever the link pointed.
  if (!me.membership && me.portal) {
    return isSafeNext(next) && /^\/portal(\/|\?|$)/.test(next) ? next : '/portal';
  }
  if (isSafeNext(next)) return next;
  return me.membership?.role.key === 'field_staff' ? '/staff' : '/app/overview';
}

export function LoginForm() {
  const t = useTranslations('auth.login');
  const router = useRouter();
  const next = useSearchParams().get('next');
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [step, setStep] = useState<'password' | 'code'>('password');

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(async () => {
      if (step === 'password') {
        const result = await api.post<MeLike | { mfaRequired: true }>('/auth/login', {
          email: form.get('email'),
          password: form.get('password'),
        });
        if ('mfaRequired' in result) {
          setStep('code');
          return;
        }
        router.replace(afterSignIn(result, next));
        router.refresh();
      } else {
        const me = await api.post<MeLike>('/auth/mfa/verify', { code: form.get('code') });
        router.replace(afterSignIn(me, next));
        router.refresh();
      }
    });
  }

  return (
    <Form className="mt-6 space-y-4" onSubmit={onSubmit}>
      {formError && <Alert tone="error" title={formError} />}

      {step === 'password' ? (
        <>
          <Field label={t('email')} error={fieldErrors.email}>
            {(f) => (
              <Input
                id={f.id}
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-invalid={f.invalid}
                aria-describedby={f.describedBy}
              />
            )}
          </Field>
          <Field
            label={t('password')}
            error={fieldErrors.password}
            labelAside={
              <Link href="/forgot-password" className="text-sm text-primary hover:underline">
                {t('forgot')}
              </Link>
            }
          >
            {(f) => (
              <Input
                id={f.id}
                name="password"
                type="password"
                autoComplete="current-password"
                required
                aria-invalid={f.invalid}
                aria-describedby={f.describedBy}
              />
            )}
          </Field>
        </>
      ) : (
        <Field label={t('code')} hint={t('codeHint')} error={fieldErrors.code}>
          {(f) => (
            <Input
              id={f.id}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              aria-invalid={f.invalid}
              aria-describedby={f.describedBy}
            />
          )}
        </Field>
      )}

      <Button type="submit" className="w-full" disabled={busy} aria-busy={busy}>
        {step === 'password' ? t('submit') : t('verify')}
      </Button>
    </Form>
  );
}

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { LoadingState } from '@/components/shared/LoadingState';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { useApiForm } from '../use-api-form';
import { afterSignIn } from './LoginForm';

interface Invite {
  email: string;
  companyName: string;
  /** Team invitations. */
  roleName?: string;
  /** Customer-portal invitations. */
  customerName?: string;
  existingAccount: boolean;
}

/**
 * Join a company from an invitation link: as a team member (created by an admin
 * in F2) or as a customer of the company, for the customer portal (F11).
 */
export function AcceptInviteForm({
  token,
  kind = 'team',
}: {
  token: string;
  kind?: 'team' | 'portal';
}) {
  const t = useTranslations('auth.invite');
  const base = kind === 'portal' ? '/portal-invitations' : '/invitations';
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [invite, setInvite] = useState<Invite | null | 'invalid'>(null);

  useEffect(() => {
    api
      .post<Invite>(`${base}/lookup`, { token })
      .then(setInvite)
      .catch(() => setInvite('invalid'));
  }, [token, base]);

  if (invite === null) return <LoadingState label={t('loading')} rows={2} />;
  if (invite === 'invalid') {
    return (
      <Alert tone="error" title={t('invalidTitle')} className="mt-6">
        {t('invalidBody')}
      </Alert>
    );
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      const result = await api.post<
        | { membership: { role: { key: string } } | null; portal?: { customerId: string } | null }
        | { mfaRequired: true }
      >(`${base}/accept`, {
        token,
        name: f.get('name') ?? undefined,
        password: f.get('password'),
        acceptTerms: f.get('acceptTerms') === 'on',
      });
      if ('mfaRequired' in result) {
        router.replace('/login');
        return;
      }
      router.replace(afterSignIn(result, null));
      router.refresh();
    });
  }

  const isNew = !invite.existingAccount;
  return (
    <Form className="mt-6 space-y-4" onSubmit={onSubmit}>
      <p className="text-sm">
        {kind === 'portal'
          ? t('portalSummary', {
              company: invite.companyName,
              customer: invite.customerName ?? '',
              email: invite.email,
            })
          : t('summary', {
              company: invite.companyName,
              role: invite.roleName ?? '',
              email: invite.email,
            })}
      </p>
      {formError && <Alert tone="error" title={formError} />}
      {isNew && (
        <Field label={t('name')} error={fieldErrors.name}>
          {(a) => (
            <Input
              id={a.id}
              name="name"
              autoComplete="name"
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
      )}
      <Field
        label={isNew ? t('newPassword') : t('existingPassword')}
        hint={isNew ? t('passwordHint') : undefined}
        error={fieldErrors.password}
      >
        {(a) => (
          <Input
            id={a.id}
            name="password"
            type="password"
            autoComplete={isNew ? 'new-password' : 'current-password'}
            required
            aria-invalid={a.invalid}
            aria-describedby={a.describedBy}
          />
        )}
      </Field>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="acceptTerms"
          required
          className="mt-0.5 size-5 accent-primary"
        />
        <span>
          {t.rich('terms', {
            terms: (c) => (
              <Link href="/legal/terms" target="_blank" className="text-primary underline">
                {c}
              </Link>
            ),
            privacy: (c) => (
              <Link href="/legal/privacy" target="_blank" className="text-primary underline">
                {c}
              </Link>
            ),
          })}
        </span>
      </label>
      {fieldErrors.acceptTerms && (
        <p className="text-sm text-destructive">{fieldErrors.acceptTerms}</p>
      )}
      <Button type="submit" className="w-full" disabled={busy} aria-busy={busy}>
        {kind === 'portal' ? t('portalSubmit') : t('submit')}
      </Button>
    </Form>
  );
}

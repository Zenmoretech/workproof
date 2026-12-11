'use client';

import { ShieldCheck, ShieldOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { useApiForm } from '../use-api-form';

/** Two-step sign-in with an authenticator app (spec §14 MFA). */
export function MfaSettings({
  enabled,
  emailVerified,
}: {
  enabled: boolean;
  emailVerified: boolean;
}) {
  const t = useTranslations('account.mfa');
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);

  function start() {
    void run(async () => {
      setSetup(await api.post('/auth/mfa/setup'));
    });
  }

  function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get('code');
    void run(async () => {
      await api.post(enabled ? '/auth/mfa/disable' : '/auth/mfa/enable', { code });
      setSetup(null);
      router.refresh();
    });
  }

  const codeField = (
    <Field label={t('code')} hint={t('codeHint')} error={fieldErrors.code}>
      {(a) => (
        <Input
          id={a.id}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          className="max-w-40"
          aria-invalid={a.invalid}
          aria-describedby={a.describedBy}
        />
      )}
    </Field>
  );

  return (
    <section
      aria-labelledby="mfa-heading"
      className="max-w-xl space-y-4 rounded-xl border bg-card shadow-card p-5"
    >
      <div className="flex items-center gap-2">
        {enabled ? (
          <ShieldCheck aria-hidden className="size-5 text-success" />
        ) : (
          <ShieldOff aria-hidden className="size-5 text-muted-foreground" />
        )}
        <h2 id="mfa-heading" className="text-base font-semibold">
          {t('title')}
        </h2>
        <span className="ml-auto text-sm font-medium">{enabled ? t('on') : t('off')}</span>
      </div>
      <p className="text-sm text-muted-foreground">{t('body')}</p>
      {formError && <Alert tone="error" title={formError} />}
      {!emailVerified && !enabled && <Alert tone="warning" title={t('verifyFirst')} />}

      {enabled ? (
        <Form onSubmit={confirm} className="space-y-3">
          <p className="text-sm">{t('disableHelp')}</p>
          {codeField}
          <Button type="submit" variant="destructive" disabled={busy} aria-busy={busy}>
            {t('disable')}
          </Button>
        </Form>
      ) : setup ? (
        <Form onSubmit={confirm} className="space-y-3">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>{t('step1')}</li>
            <li>
              {t('step2')}{' '}
              <a href={setup.otpauthUri} className="text-primary underline">
                {t('openApp')}
              </a>
              <code className="mt-1 block select-all break-all rounded bg-muted px-2 py-1 font-mono text-sm">
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </code>
            </li>
            <li>{t('step3')}</li>
          </ol>
          {codeField}
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('enable')}
          </Button>
        </Form>
      ) : (
        <Button onClick={start} disabled={busy || !emailVerified} aria-busy={busy}>
          {t('setUp')}
        </Button>
      )}
    </section>
  );
}

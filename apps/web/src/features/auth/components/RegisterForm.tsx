'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { BUSINESS_CATEGORIES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input, Select } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { browserDefaults, suggestedCurrency } from '../locale-options';
import { useApiForm } from '../use-api-form';
import { useLocaleLists } from '../use-locale-lists';

/** Company sign-up (spec §6.1): company details, owner account, Terms acceptance. */
export function RegisterForm() {
  const t = useTranslations('auth.register');
  const tCat = useTranslations('categories');
  const locale = useLocale();
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();

  const [country, setCountry] = useState('');
  const [timeZone, setTimeZone] = useState('');
  const [currency, setCurrency] = useState('');
  const { countries, zones, currencies } = useLocaleLists(locale, { country, timeZone, currency });

  // Suggest from the visitor's browser once it is available (client only).
  useEffect(() => {
    const d = browserDefaults();
    setTimeZone((tz) => tz || d.timeZone);
    if (d.country) {
      setCountry((c) => c || d.country);
      setCurrency((c) => c || suggestedCurrency(d.country));
    }
  }, []);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api.post('/auth/register', {
        companyName: f.get('companyName'),
        businessCategory: f.get('businessCategory'),
        countryCode: country,
        timezone: timeZone,
        baseCurrency: currency,
        language: f.get('language'),
        name: f.get('name'),
        email: f.get('email'),
        password: f.get('password'),
        acceptTerms: f.get('acceptTerms') === 'on',
      });
      router.replace('/app/onboarding');
      router.refresh();
    });
  }

  const err = fieldErrors;

  return (
    <Form className="mt-6 space-y-6" onSubmit={onSubmit}>
      {formError && <Alert tone="error" title={formError} />}

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold">{t('companySection')}</legend>
        <Field label={t('companyName')} error={err.companyName}>
          {(a) => (
            <Input
              id={a.id}
              name="companyName"
              autoComplete="organization"
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('businessCategory')} error={err.businessCategory}>
          {(a) => (
            <Select
              id={a.id}
              name="businessCategory"
              required
              defaultValue=""
              aria-invalid={a.invalid}
            >
              <option value="" disabled>
                {t('choose')}
              </option>
              {BUSINESS_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tCat(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('country')} error={err.countryCode}>
            {(a) => (
              <Select
                id={a.id}
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value);
                  const s = suggestedCurrency(e.target.value);
                  if (s) setCurrency(s);
                }}
                required
                aria-invalid={a.invalid}
              >
                <option value="" disabled>
                  {t('choose')}
                </option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('currency')} error={err.baseCurrency}>
            {(a) => (
              <Select
                id={a.id}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                required
                aria-invalid={a.invalid}
              >
                <option value="" disabled>
                  {t('choose')}
                </option>
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('timezone')} error={err.timezone}>
            {(a) => (
              <Select
                id={a.id}
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                required
                aria-invalid={a.invalid}
              >
                <option value="" disabled>
                  {t('choose')}
                </option>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('language')} error={err.language}>
            {(a) => (
              <Select id={a.id} name="language" defaultValue={locale === 'ta' ? 'ta' : 'en'}>
                <option value="en">English</option>
                <option value="ta">தமிழ்</option>
              </Select>
            )}
          </Field>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold">{t('ownerSection')}</legend>
        <Field label={t('name')} error={err.name}>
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
        <Field label={t('email')} error={err.email}>
          {(a) => (
            <Input
              id={a.id}
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('password')} hint={t('passwordHint')} error={err.password}>
          {(a) => (
            <Input
              id={a.id}
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
      </fieldset>

      <div className="space-y-1.5">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="acceptTerms"
            required
            className="mt-0.5 size-5 shrink-0 accent-primary"
            aria-invalid={Boolean(err.acceptTerms)}
            aria-describedby={err.acceptTerms ? 'terms-error' : undefined}
          />
          <span>
            {t.rich('terms', {
              terms: (chunks) => (
                <Link href="/legal/terms" target="_blank" className="text-primary underline">
                  {chunks}
                </Link>
              ),
              privacy: (chunks) => (
                <Link href="/legal/privacy" target="_blank" className="text-primary underline">
                  {chunks}
                </Link>
              ),
            })}
          </span>
        </label>
        {err.acceptTerms && (
          <p id="terms-error" className="text-sm text-destructive">
            {err.acceptTerms}
          </p>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={busy} aria-busy={busy}>
        {t('submit')}
      </Button>
    </Form>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { BUSINESS_CATEGORIES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input, Select } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { useLocaleLists } from '@/features/auth/use-locale-lists';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Company } from '../types';

/** Settings → Company (spec F1): profile, time zone, currency, language, category. */
export function CompanyForm({ company, canEdit }: { company: Company; canEdit: boolean }) {
  const t = useTranslations('settingsCompany');
  const tReg = useTranslations('auth.register');
  const tCat = useTranslations('categories');
  const locale = useLocale();
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [saved, setSaved] = useState<'saved' | 'unchanged' | null>(null);

  const { countries, zones, currencies } = useLocaleLists(locale, {
    country: company.countryCode,
    timeZone: company.timezone,
    currency: company.baseCurrency,
  });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const next: Record<string, unknown> = {
      name: String(f.get('name') ?? ''),
      businessCategory: String(f.get('businessCategory') ?? ''),
      countryCode: String(f.get('countryCode') ?? ''),
      timezone: String(f.get('timezone') ?? ''),
      baseCurrency: String(f.get('baseCurrency') ?? ''),
      defaultLanguage: String(f.get('defaultLanguage') ?? ''),
      locationRetentionDays: Number(f.get('locationRetentionDays') || 90),
    };
    // Send only what changed, so the activity log shows exactly what was edited.
    const changes = Object.fromEntries(
      Object.entries(next).filter(
        ([k, v]) => v !== (company as unknown as Record<string, unknown>)[k],
      ),
    );
    setSaved(null);
    if (Object.keys(changes).length === 0) {
      setSaved('unchanged');
      return;
    }
    void run(async () => {
      await api.patch('/company', changes);
      setSaved('saved');
      router.refresh();
    });
  }

  const err = fieldErrors;
  return (
    <Form onSubmit={onSubmit} className="max-w-xl space-y-4">
      {!canEdit && <Alert tone="info" title={t('readOnly')} />}
      {formError && <Alert tone="error" title={formError} />}
      {saved === 'saved' && <Alert tone="success" title={t('saved')} />}
      {saved === 'unchanged' && <Alert tone="info" title={t('unchanged')} />}
      <fieldset disabled={!canEdit || busy} className="space-y-4">
        <Field label={tReg('companyName')} error={err.name}>
          {(a) => (
            <Input
              id={a.id}
              name="name"
              defaultValue={company.name}
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={tReg('businessCategory')} error={err.businessCategory}>
          {(a) => (
            <Select
              id={a.id}
              name="businessCategory"
              defaultValue={company.businessCategory ?? 'other'}
            >
              {BUSINESS_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tCat(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tReg('country')} error={err.countryCode}>
            {(a) => (
              <Select id={a.id} name="countryCode" defaultValue={company.countryCode}>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={tReg('currency')} hint={t('currencyHint')} error={err.baseCurrency}>
            {(a) => (
              <Select
                id={a.id}
                name="baseCurrency"
                defaultValue={company.baseCurrency}
                aria-describedby={a.describedBy}
              >
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={tReg('timezone')} error={err.timezone}>
            {(a) => (
              <Select id={a.id} name="timezone" defaultValue={company.timezone}>
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('defaultLanguage')} error={err.defaultLanguage}>
            {(a) => (
              <Select id={a.id} name="defaultLanguage" defaultValue={company.defaultLanguage}>
                <option value="en">English</option>
                <option value="ta">தமிழ்</option>
              </Select>
            )}
          </Field>
          <Field
            label={t('locationRetention')}
            hint={t('locationRetentionHint')}
            error={err.locationRetentionDays}
          >
            {(a) => (
              <Input
                id={a.id}
                name="locationRetentionDays"
                type="number"
                min={1}
                max={3650}
                defaultValue={company.locationRetentionDays ?? 90}
                aria-describedby={a.describedBy}
              />
            )}
          </Field>
        </div>
        {canEdit && (
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('save')}
          </Button>
        )}
      </fieldset>
    </Form>
  );
}

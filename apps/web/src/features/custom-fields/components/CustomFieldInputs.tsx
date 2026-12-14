'use client';

import { useTranslations } from 'next-intl';
import { Field, Input, Select } from '@/components/ui/field';
import type { CustomFieldDef, CustomValues } from '../types';

const name = (key: string) => `cf:${key}`;

/**
 * Inputs for the company's own fields (spec §9), for create and edit forms.
 * Archived fields are not shown. Errors come keyed "customFields.<key>".
 */
export function CustomFieldInputs({
  fields,
  values = {},
  errors = {},
}: {
  fields: CustomFieldDef[];
  values?: CustomValues;
  errors?: Record<string, string>;
}) {
  const t = useTranslations('customFields');
  const active = fields.filter((f) => !f.archived);
  if (active.length === 0) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {active.map((f) => {
        const current = values[f.key];
        const error = errors[`customFields.${f.key}`];
        const label = f.required && f.fieldType !== 'BOOLEAN' ? `${f.label} *` : f.label;
        if (f.fieldType === 'BOOLEAN') {
          return (
            <div key={f.key} className="flex items-center gap-2 self-end pb-2">
              <input
                id={`cf-${f.key}`}
                type="checkbox"
                name={name(f.key)}
                defaultChecked={current === true}
                className="size-5"
              />
              <label htmlFor={`cf-${f.key}`} className="text-sm font-medium">
                {f.label}
              </label>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </div>
          );
        }
        return (
          <Field key={f.key} label={label} error={error} hint={f.helpText ?? undefined}>
            {(a) =>
              f.fieldType === 'SELECT' ? (
                <Select
                  id={a.id}
                  name={name(f.key)}
                  defaultValue={typeof current === 'string' ? current : ''}
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                  required={f.required}
                >
                  <option value="">{t('choose')}</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id={a.id}
                  name={name(f.key)}
                  type={
                    f.fieldType === 'NUMBER' ? 'number' : f.fieldType === 'DATE' ? 'date' : 'text'
                  }
                  step={f.fieldType === 'NUMBER' ? 'any' : undefined}
                  maxLength={f.fieldType === 'TEXT' ? 2000 : undefined}
                  defaultValue={current === undefined ? '' : String(current)}
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                  required={f.required}
                />
              )
            }
          </Field>
        );
      })}
    </div>
  );
}

/**
 * Reads the answers from a form, as the API expects them: numbers as numbers,
 * yes/no as true/false, and null for an emptied field (which clears it).
 */
export function readCustomFieldValues(form: FormData, fields: CustomFieldDef[]) {
  const out: Record<string, string | number | boolean | null> = {};
  for (const f of fields) {
    if (f.archived) continue;
    if (f.fieldType === 'BOOLEAN') {
      out[f.key] = form.get(name(f.key)) === 'on';
      continue;
    }
    const raw = String(form.get(name(f.key)) ?? '').trim();
    if (raw === '') out[f.key] = null;
    else if (f.fieldType === 'NUMBER')
      out[f.key] = Number.isFinite(Number(raw)) ? Number(raw) : raw;
    else out[f.key] = raw;
  }
  return out;
}

/** One answer as text for reading: yes/no in the person's language, dates as written. */
export function useCustomValueText() {
  const t = useTranslations('customFields');
  return (f: CustomFieldDef, v: unknown) =>
    v === undefined || v === null || v === ''
      ? t('empty')
      : f.fieldType === 'BOOLEAN'
        ? v
          ? t('yes')
          : t('no')
        : String(v);
}

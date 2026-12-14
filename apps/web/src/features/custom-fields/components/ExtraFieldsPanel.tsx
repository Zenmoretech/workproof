'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form, useHydrated } from '@/components/ui/form';
import { useApiForm } from '@/features/auth/use-api-form';
import { api } from '@/lib/api-client';
import type { CustomFieldDef, CustomValues } from '../types';
import { CustomFieldInputs, readCustomFieldValues, useCustomValueText } from './CustomFieldInputs';

/**
 * "Extra details" on a job or customer page: the company's own fields (spec §9),
 * and an edit form for people who may change the record.
 */
export function ExtraFieldsPanel({
  fields,
  values: initial,
  canEdit,
  path,
  version,
}: {
  fields: CustomFieldDef[];
  values: CustomValues;
  canEdit: boolean;
  /** The record's API path, e.g. /jobs/<id>; answers are saved with PATCH. */
  path: string;
  /** A job's edit version, so two people cannot overwrite each other. */
  version?: number;
}) {
  const t = useTranslations('customFields');
  const hydrated = useHydrated();
  const valueText = useCustomValueText();
  const [values, setValues] = useState(initial);
  const [editing, setEditing] = useState(false);
  const { busy, formError, fieldErrors, run } = useApiForm();

  // Archived fields still show when the record has an answer for them.
  const shown = fields.filter((f) => !f.archived || values[f.key] !== undefined);
  if (shown.length === 0) return null;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const answers = readCustomFieldValues(new FormData(e.currentTarget), fields);
    void run(async () => {
      const saved = await api.patch<{ customFields: CustomValues }>(path, {
        customFields: answers,
        ...(version ? { version } : {}),
      });
      setValues(saved?.customFields ?? values);
      setEditing(false);
      // A job's version changed: reload so the next edit uses the new one.
      if (version) window.location.reload();
    });
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-4"
      aria-labelledby="extra-fields"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="extra-fields" className="text-base font-semibold">
          {t('panelTitle')}
        </h2>
        {canEdit && !editing && fields.some((f) => !f.archived) && (
          <Button
            variant="outline"
            className="h-9"
            disabled={!hydrated}
            onClick={() => setEditing(true)}
          >
            {t('edit')}
          </Button>
        )}
      </div>
      {editing ? (
        <Form onSubmit={onSubmit} className="space-y-4">
          {formError && <Alert tone="error" title={formError} />}
          <CustomFieldInputs fields={fields} values={values} errors={fieldErrors} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy}>
              {t('save')}
            </Button>
            <Button variant="outline" onClick={() => setEditing(false)} disabled={busy}>
              {t('cancel')}
            </Button>
          </div>
        </Form>
      ) : (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {shown.map((f) => (
            <div key={f.key}>
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="font-medium whitespace-pre-wrap">{valueText(f, values[f.key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

'use client';

import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import {
  CUSTOM_FIELD_TYPES,
  type CustomFieldEntity,
  type CustomFieldType,
} from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { useApiForm } from '@/features/auth/use-api-form';
import { api } from '@/lib/api-client';
import type { CustomFieldDef } from '../types';

/** Choices are typed one per line (or separated by commas). */
const splitChoices = (raw: string) =>
  [
    ...new Set(
      raw
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 30);

/**
 * Settings > Extra fields (spec §9): the company's own fields on jobs and
 * customers. Type and key never change after creation, so stored answers keep
 * their meaning; a field that is no longer wanted is archived, not deleted.
 */
export function CustomFieldsManager({
  fields: initial,
  canManage,
}: {
  fields: CustomFieldDef[];
  canManage: boolean;
}) {
  const t = useTranslations('customFields');
  const [fields, setFields] = useState(initial);
  const replace = (f: CustomFieldDef) =>
    setFields((all) =>
      [...all.filter((x) => x.id !== f.id), f].sort((a, b) => a.sortOrder - b.sortOrder),
    );

  return (
    <div className="space-y-6">
      {(['JOB', 'CUSTOMER'] as const).map((entity) => (
        <EntityFields
          key={entity}
          entity={entity}
          fields={fields.filter((f) => f.entity === entity)}
          canManage={canManage}
          onSaved={replace}
          title={t(`entity.${entity}`)}
        />
      ))}
    </div>
  );
}

function EntityFields({
  entity,
  fields,
  canManage,
  onSaved,
  title,
}: {
  entity: CustomFieldEntity;
  fields: CustomFieldDef[];
  canManage: boolean;
  onSaved: (f: CustomFieldDef) => void;
  title: string;
}) {
  const t = useTranslations('customFields');
  const [editing, setEditing] = useState<CustomFieldDef | 'new' | null>(null);
  const { busy, formError, run } = useApiForm();
  const active = fields.filter((f) => !f.archived);
  const archived = fields.filter((f) => f.archived);

  function patch(f: CustomFieldDef, body: Record<string, unknown>) {
    void run(async () => onSaved(await api.patch<CustomFieldDef>(`/custom-fields/${f.id}`, body)));
  }

  /** Swaps sort positions with the neighbour above or below. */
  function move(index: number, by: -1 | 1) {
    const a = active[index];
    const b = active[index + by];
    if (!a || !b) return;
    void run(async () => {
      const [x, y] = await Promise.all([
        api.patch<CustomFieldDef>(`/custom-fields/${a.id}`, { sortOrder: b.sortOrder }),
        api.patch<CustomFieldDef>(`/custom-fields/${b.id}`, { sortOrder: a.sortOrder }),
      ]);
      onSaved(x);
      onSaved(y);
    });
  }

  return (
    <section
      className="space-y-3 rounded-xl border bg-card shadow-card p-4"
      aria-labelledby={`fields-${entity}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={`fields-${entity}`} className="text-base font-semibold">
          {title}
        </h3>
        {canManage && editing === null && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-4" />
            {t('add')}
          </Button>
        )}
      </div>
      {formError && <Alert tone="error" title={formError} />}
      {editing && (
        <FieldForm
          entity={entity}
          field={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(f) => {
            onSaved(f);
            setEditing(null);
          }}
        />
      )}
      {active.length === 0 && !editing ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y">
          {active.map((f, i) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {f.label}
                  {f.required && (
                    <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">
                      {t('requiredBadge')}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(`type.${f.fieldType}`)}
                  {f.fieldType === 'SELECT' ? ` · ${f.options.join(', ')}` : ''}
                </p>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy || i === 0}
                    aria-label={t('moveUp', { label: f.label })}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp aria-hidden className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy || i === active.length - 1}
                    aria-label={t('moveDown', { label: f.label })}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown aria-hidden className="size-4" />
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(f)}>
                    {t('edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch(f, { archived: true })}
                  >
                    {t('archive')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {t('archivedCount', { count: archived.length })}
          </summary>
          <ul className="mt-2 divide-y">
            {archived.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 py-2">
                <span>{f.label}</span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch(f, { archived: false })}
                  >
                    {t('restore')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function FieldForm({
  entity,
  field,
  onCancel,
  onSaved,
}: {
  entity: CustomFieldEntity;
  field: CustomFieldDef | null;
  onCancel: () => void;
  onSaved: (f: CustomFieldDef) => void;
}) {
  const t = useTranslations('customFields');
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [type, setType] = useState<CustomFieldType>(field?.fieldType ?? 'TEXT');

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const help = String(f.get('helpText') ?? '').trim();
    const common = {
      label: String(f.get('label') ?? '').trim(),
      required: f.get('required') === 'on',
      helpText: help || null,
      ...(type === 'SELECT' ? { options: splitChoices(String(f.get('options') ?? '')) } : {}),
    };
    void run(async () =>
      onSaved(
        field
          ? await api.patch<CustomFieldDef>(`/custom-fields/${field.id}`, common)
          : await api.post<CustomFieldDef>('/custom-fields', {
              ...common,
              entity,
              fieldType: type,
            }),
      ),
    );
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('label')} error={fieldErrors.label}>
          {(a) => (
            <Input
              id={a.id}
              name="label"
              required
              maxLength={80}
              defaultValue={field?.label ?? ''}
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('fieldType')} hint={field ? t('typeFixed') : undefined}>
          {(a) => (
            <Select
              id={a.id}
              name="fieldType"
              value={type}
              disabled={!!field}
              aria-describedby={a.describedBy}
              onChange={(e) => setType(e.target.value as CustomFieldType)}
            >
              {CUSTOM_FIELD_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`type.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {type === 'SELECT' && (
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="cf-options" className="text-sm font-medium">
              {t('options')}
            </label>
            <textarea
              id="cf-options"
              name="options"
              rows={3}
              required
              defaultValue={field?.options.join('\n') ?? ''}
              aria-describedby="cf-options-hint"
              className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
            />
            <p id="cf-options-hint" className="text-xs text-muted-foreground">
              {t('optionsHint')}
            </p>
            {fieldErrors.options && (
              <p className="text-sm text-destructive">{fieldErrors.options}</p>
            )}
          </div>
        )}
        <Field label={t('helpText')}>
          {(a) => (
            <Input id={a.id} name="helpText" maxLength={200} defaultValue={field?.helpText ?? ''} />
          )}
        </Field>
        {type !== 'BOOLEAN' && (
          <div className="flex items-center gap-2 self-end pb-2">
            <input
              id="cf-required"
              type="checkbox"
              name="required"
              defaultChecked={field?.required ?? false}
              className="size-5"
            />
            <label htmlFor="cf-required" className="text-sm font-medium">
              {t('required')}
            </label>
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('save')}
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

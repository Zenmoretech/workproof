'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  APPROVAL_POLICIES,
  CHECKLIST_RESPONSE_TYPES,
  JOB_PRIORITIES,
  LOCATION_CAPTURE,
} from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import type { ChecklistTemplate, JobType } from '../types';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error');
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

// ---------------------------------------------------------------------------
// Job types (spec §9: label, description, default duration, priority,
// billable default, approval policy, checklist, required evidence)
// ---------------------------------------------------------------------------

export function JobTypesManager({
  jobTypes: initial,
  checklists,
  canManage,
}: {
  jobTypes: JobType[];
  checklists: ChecklistTemplate[];
  canManage: boolean;
}) {
  const t = useTranslations('jobSetup.types');
  const tj = useTranslations('jobs');
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<JobType | 'new' | null>(null);
  const { busy, error, save } = useSave();
  const id = useId();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => {
      const v = String(f.get(k) ?? '').trim();
      return v === '' ? null : v;
    };
    const photos = Number(f.get('photos') || 0);
    const body = {
      name: text('name') ?? '',
      description: text('description'),
      defaultDurationMinutes: text('duration') ? Number(text('duration')) : null,
      defaultPriority: f.get('priority'),
      billableDefault: f.get('billable') === 'on',
      approvalPolicy: f.get('approvalPolicy'),
      checklistTemplateId: text('checklist'),
      locationCapture: f.get('locationCapture') ?? 'OFF',
      requiredEvidence:
        photos > 0
          ? [
              {
                type: 'photo',
                minimumCount: photos,
                visibility: f.get('photosVisible') === 'on' ? 'customer' : 'internal',
              },
            ]
          : [],
      ...(editing !== 'new' ? { status: f.get('active') === 'on' ? 'ACTIVE' : 'INACTIVE' } : {}),
    };
    const saved = await save(() =>
      editing === 'new'
        ? api.post<JobType>('/job-types', body)
        : api.patch<JobType>(`/job-types/${(editing as JobType).id}`, body),
    );
    if (saved) {
      setList((l) =>
        [...l.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setEditing(null);
    }
  }

  const current = editing && editing !== 'new' ? editing : null;
  return (
    <div className="space-y-4">
      {canManage && !editing && (
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden className="size-4" />
          {t('add')}
        </Button>
      )}
      {editing && (
        <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-4">
          <h2 className="text-base font-semibold">
            {current ? t('editTitle', { name: current.name }) : t('addTitle')}
          </h2>
          {error && <Alert tone="error" title={error} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor={`${id}-name`} className="text-sm font-medium">
                {t('name')}
              </label>
              <input
                id={`${id}-name`}
                name="name"
                required
                maxLength={120}
                defaultValue={current?.name}
                className={control}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor={`${id}-description`} className="text-sm font-medium">
                {t('description')}
              </label>
              <input
                id={`${id}-description`}
                name="description"
                maxLength={1000}
                defaultValue={current?.description ?? ''}
                className={control}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-duration`} className="text-sm font-medium">
                {t('duration')}
              </label>
              <input
                id={`${id}-duration`}
                name="duration"
                type="number"
                min={1}
                defaultValue={current?.defaultDurationMinutes ?? ''}
                className={control}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-priority`} className="text-sm font-medium">
                {t('priority')}
              </label>
              <select
                id={`${id}-priority`}
                name="priority"
                defaultValue={current?.defaultPriority ?? 'NORMAL'}
                className={control}
              >
                {JOB_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {tj(`priority.${p}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-approval`} className="text-sm font-medium">
                {t('approval')}
              </label>
              <select
                id={`${id}-approval`}
                name="approvalPolicy"
                defaultValue={current?.approvalPolicy ?? 'NONE'}
                className={control}
              >
                {APPROVAL_POLICIES.map((p) => (
                  <option key={p} value={p}>
                    {tj(`approvalPolicy.${p}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-checklist`} className="text-sm font-medium">
                {t('checklist')}
              </label>
              <select
                id={`${id}-checklist`}
                name="checklist"
                defaultValue={
                  checklists.find((c) => c.familyId === current?.checklist?.familyId)?.id ?? ''
                }
                className={control}
              >
                <option value="">{t('noChecklist')}</option>
                {checklists.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-photos`} className="text-sm font-medium">
                {t('photos')}
              </label>
              <input
                id={`${id}-photos`}
                name="photos"
                type="number"
                min={0}
                max={50}
                defaultValue={
                  current?.requiredEvidence.find((r) => r.type === 'photo')?.minimumCount ?? 0
                }
                className={control}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-location`} className="text-sm font-medium">
                {t('location')}
              </label>
              <select
                id={`${id}-location`}
                name="locationCapture"
                defaultValue={current?.locationCapture ?? 'OFF'}
                aria-describedby={`${id}-location-hint`}
                className={control}
              >
                {LOCATION_CAPTURE.map((v) => (
                  <option key={v} value={v}>
                    {t(`locationOption.${v}`)}
                  </option>
                ))}
              </select>
              <p id={`${id}-location-hint`} className="text-xs text-muted-foreground">
                {t('locationHint')}
              </p>
            </div>
            <div className="space-y-2 pt-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="photosVisible"
                  className="size-5"
                  defaultChecked={current?.requiredEvidence.some(
                    (r) => r.visibility === 'customer',
                  )}
                />
                {t('photosVisible')}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="billable"
                  className="size-5"
                  defaultChecked={current?.billableDefault ?? true}
                />
                {t('billable')}
              </label>
              {current && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="active"
                    className="size-5"
                    defaultChecked={current.status === 'ACTIVE'}
                  />
                  {t('active')}
                </label>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy}>
              {t('save')}
            </Button>
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t('cancel')}
            </Button>
          </div>
        </Form>
      )}
      {list.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {list.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {x.name}
                  {x.status === 'INACTIVE' && (
                    <span className="ml-2 text-xs text-muted-foreground">{t('inactive')}</span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {tj(`approvalPolicy.${x.approvalPolicy}`)}
                  {x.checklist?.name ? ` · ${t('withChecklist', { name: x.checklist.name })}` : ''}
                  {x.defaultDurationMinutes
                    ? ` · ${tj('minutes', { count: x.defaultDurationMinutes })}`
                    : ''}
                  {x.locationCapture && x.locationCapture !== 'OFF'
                    ? ` · ${t(`locationOption.${x.locationCapture}`)}`
                    : ''}
                </p>
              </div>
              {canManage && (
                <Button variant="outline" className="h-9" onClick={() => setEditing(x)}>
                  {t('edit')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Checklist templates: versioned; saving makes the next version
// ---------------------------------------------------------------------------

interface Row {
  key: string;
  section: string;
  label: string;
  responseType: (typeof CHECKLIST_RESPONSE_TYPES)[number];
  required: boolean;
  evidenceRequired: boolean;
  options: string;
}

const emptyRow = (): Row => ({
  key: crypto.randomUUID(),
  section: '',
  label: '',
  responseType: 'CHECKBOX',
  required: true,
  evidenceRequired: false,
  options: '',
});

export function ChecklistsManager({
  checklists: initial,
  jobTypes,
  canManage,
}: {
  checklists: ChecklistTemplate[];
  jobTypes: JobType[];
  canManage: boolean;
}) {
  const t = useTranslations('jobSetup.checklists');
  const tType = useTranslations('jobSetup.responseType');
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<ChecklistTemplate | 'new' | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const { busy, error, save } = useSave();
  const id = useId();

  function open(c: ChecklistTemplate | 'new') {
    setEditing(c);
    setRows(
      c === 'new'
        ? [emptyRow()]
        : c.items.map((i) => ({
            key: i.id,
            section: i.section ?? '',
            label: i.label,
            responseType: i.responseType,
            required: i.required,
            evidenceRequired: i.evidenceRequired,
            options: (i.options ?? []).join(', '),
          })),
    );
  }

  const update = (key: string, patch: Partial<Row>) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      name: String(f.get('name') ?? '').trim(),
      jobTypeId: String(f.get('jobTypeId') ?? '') || null,
      items: rows
        .filter((r) => r.label.trim())
        .map((r) => ({
          section: r.section.trim() || null,
          label: r.label.trim(),
          responseType: r.responseType,
          required: r.required,
          evidenceRequired: r.evidenceRequired,
          ...(r.responseType === 'SELECT'
            ? {
                options: r.options
                  .split(',')
                  .map((o) => o.trim())
                  .filter(Boolean),
              }
            : {}),
        })),
    };
    const saved = await save(() =>
      editing === 'new'
        ? api.post<ChecklistTemplate>('/checklists', body)
        : api.put<ChecklistTemplate>(`/checklists/${(editing as ChecklistTemplate).id}`, body),
    );
    if (saved) {
      setList((l) =>
        [...l.filter((x) => x.familyId !== saved.familyId), saved].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
      setEditing(null);
    }
  }

  async function archive(c: ChecklistTemplate) {
    const ok = await save(() => api.post(`/checklists/${c.id}/archive`));
    if (ok !== null) setList((l) => l.filter((x) => x.id !== c.id));
  }

  const current = editing && editing !== 'new' ? editing : null;
  return (
    <div className="space-y-4">
      {error && <Alert tone="error" title={error} />}
      {canManage && !editing && (
        <Button onClick={() => open('new')}>
          <Plus aria-hidden className="size-4" />
          {t('add')}
        </Button>
      )}
      {editing && (
        <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-4">
          <h2 className="text-base font-semibold">
            {current
              ? t('editTitle', { name: current.name, version: current.version + 1 })
              : t('addTitle')}
          </h2>
          {current && <p className="text-sm text-muted-foreground">{t('versionNote')}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={`${id}-name`} className="text-sm font-medium">
                {t('name')}
              </label>
              <input
                id={`${id}-name`}
                name="name"
                required
                maxLength={120}
                defaultValue={current?.name}
                className={control}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-type`} className="text-sm font-medium">
                {t('jobType')}
              </label>
              <select
                id={`${id}-type`}
                name="jobTypeId"
                defaultValue={current?.jobTypeId ?? ''}
                className={control}
              >
                <option value="">{t('anyType')}</option>
                {jobTypes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">{t('items')}</legend>
            {rows.map((r, n) => (
              <div
                key={r.key}
                className="grid gap-2 rounded-md border p-3 sm:grid-cols-6"
                data-testid="checklist-row"
              >
                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor={`${r.key}-label`} className="text-xs font-medium">
                    {t('itemLabel', { n: n + 1 })}
                  </label>
                  <input
                    id={`${r.key}-label`}
                    value={r.label}
                    onChange={(e) => update(r.key, { label: e.target.value })}
                    maxLength={300}
                    className={control}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${r.key}-section`} className="text-xs font-medium">
                    {t('section')}
                  </label>
                  <input
                    id={`${r.key}-section`}
                    value={r.section}
                    onChange={(e) => update(r.key, { section: e.target.value })}
                    maxLength={120}
                    className={control}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${r.key}-type`} className="text-xs font-medium">
                    {t('answerType')}
                  </label>
                  <select
                    id={`${r.key}-type`}
                    value={r.responseType}
                    onChange={(e) =>
                      update(r.key, { responseType: e.target.value as Row['responseType'] })
                    }
                    className={control}
                  >
                    {CHECKLIST_RESPONSE_TYPES.map((x) => (
                      <option key={x} value={x}>
                        {tType(x)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 text-xs sm:col-span-2">
                  <label className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={r.required}
                      onChange={(e) => update(r.key, { required: e.target.checked })}
                      className="size-5"
                    />
                    {t('required')}
                  </label>
                  <label className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={r.evidenceRequired}
                      onChange={(e) => update(r.key, { evidenceRequired: e.target.checked })}
                      className="size-5"
                    />
                    {t('photoRequired')}
                  </label>
                </div>
                {r.responseType === 'SELECT' && (
                  <div className="space-y-1 sm:col-span-5">
                    <label htmlFor={`${r.key}-options`} className="text-xs font-medium">
                      {t('options')}
                    </label>
                    <input
                      id={`${r.key}-options`}
                      value={r.options}
                      onChange={(e) => update(r.key, { options: e.target.value })}
                      className={control}
                    />
                  </div>
                )}
                <div className="flex items-end">
                  <Button
                    variant="outline"
                    className="h-9"
                    aria-label={t('removeItem', { n: n + 1 })}
                    onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
            <Button variant="outline" onClick={() => setRows((x) => [...x, emptyRow()])}>
              <Plus aria-hidden className="size-4" />
              {t('addItem')}
            </Button>
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy}>
              {current ? t('saveVersion') : t('save')}
            </Button>
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t('cancel')}
            </Button>
          </div>
        </Form>
      )}
      {list.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t('summary', { version: c.version, items: c.items.length })}
                </p>
              </div>
              {canManage && (
                <div className="flex gap-2">
                  <Button variant="outline" className="h-9" onClick={() => open(c)}>
                    {t('edit')}
                  </Button>
                  <Button variant="outline" className="h-9" onClick={() => void archive(c)}>
                    {t('archive')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

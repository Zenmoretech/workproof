'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { APPROVAL_POLICIES, JOB_PRIORITIES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import {
  CustomFieldInputs,
  readCustomFieldValues,
} from '@/features/custom-fields/components/CustomFieldInputs';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import { JobDraftPanel, type JobDraft } from '@/features/ai/components/JobDraftPanel';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import { zonedToUtc } from '../time';
import type { ChecklistTemplate, Job, JobType, StaffLane } from '../types';
import { ScheduleWarningList } from './ScheduleWarningList';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';
const area = 'w-full rounded-xl border border-input bg-card px-3 py-2 text-base';

interface Site {
  id: string;
  label: string;
  address: string;
  status: string;
}

/**
 * Create a job (spec F5, AC-03): customer and site, job type (fills in its
 * defaults), schedule in the company's time zone, people, checklist, approval
 * and evidence rules, and tasks. Clashes come back as warnings to confirm.
 */
export function NewJobForm({
  customers,
  jobTypes,
  checklists,
  staff,
  projects = [],
  timeZone,
  canAssign,
  defaultCustomerId,
  defaultProjectId,
  doneBase,
  customFields = [],
  aiDraft = false,
}: {
  customers: { id: string; name: string }[];
  jobTypes: JobType[];
  checklists: ChecklistTemplate[];
  staff: StaffLane[];
  /** Open projects; the ones of the chosen customer are offered. */
  projects?: { id: string; number: string; name: string; customer: { id: string } }[];
  timeZone: string;
  canAssign: boolean;
  defaultCustomerId?: string;
  defaultProjectId?: string;
  /** Where the new job opens: "/app/jobs" or "/staff/jobs". */
  doneBase: string;
  /** The company's own job fields (spec §9). */
  customFields?: CustomFieldDef[];
  /** Show "describe the job" (AI draft, spec §16). */
  aiDraft?: boolean;
}) {
  const t = useTranslations('jobs.form');
  const tj = useTranslations('jobs');
  const tc = useTranslations('customFields');
  const id = useId();
  const [customerId, setCustomerId] = useState(defaultCustomerId ?? '');
  const [sites, setSites] = useState<Site[]>([]);
  const [typeId, setTypeId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const type = jobTypes.find((x) => x.id === typeId);
  const customerProjects = projects.filter((p) => p.customer.id === customerId);
  const [pending, setPending] = useState<JobDraft | null>(null);
  // A customer the AI draft matched who is not in the first page of the list.
  const [extraCustomer, setExtraCustomer] = useState<{ id: string; name: string } | null>(null);
  const customerOptions =
    extraCustomer && !customers.some((c) => c.id === extraCustomer.id)
      ? [...customers, extraCustomer]
      : customers;

  function applyDraft(d: JobDraft, customer: { id: string; name: string } | null) {
    if (customer && d.customerId === customer.id) {
      setExtraCustomer(customer);
      setCustomerId(customer.id);
    }
    if (d.jobTypeId) setTypeId(d.jobTypeId);
    setPending(d);
  }

  // Fill the form's own fields once the chosen customer's sites and job type are in place.
  useEffect(() => {
    if (!pending) return;
    const form = document.getElementById(`${id}-form`) as HTMLFormElement | null;
    if (!form) return;
    const set = (name: string, value: string | null) => {
      const el = form.elements.namedItem(name);
      if (value && el && 'value' in el) (el as unknown as HTMLInputElement).value = value;
    };
    set('title', pending.title);
    set('description', pending.description);
    set('priority', pending.priority);
    set('day', pending.day);
    set('start', pending.start);
    set('end', pending.end);
    set('tasks', pending.tasks.join('\n'));
    if (pending.siteId && !sites.some((x) => x.id === pending.siteId)) return; // sites still loading
    set('siteId', pending.siteId);
    setPending(null);
  }, [pending, sites, typeId, id]);

  useEffect(() => {
    setSites([]);
    if (!customerId) return;
    let live = true;
    api
      .get<Site[]>(`/customers/${customerId}/sites`)
      .then((s) => live && setSites(s.filter((x) => x.status === 'ACTIVE')))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [customerId]);

  const conflict = error?.code === 'CONFLICT' ? error : null;
  const fieldErrors = error?.fieldErrors() ?? {};

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => {
      const v = String(f.get(k) ?? '').trim();
      return v === '' ? null : v;
    };
    const day = text('day');
    const start = text('start');
    const end = text('end');
    const photos = Number(f.get('photos') || 0);
    const body: Record<string, unknown> = {
      customerId,
      siteId: text('siteId'),
      projectId: text('projectId'),
      jobTypeId: typeId || null,
      title: text('title') ?? '',
      description: text('description'),
      instructions: text('instructions'),
      materials: text('materials'),
      priority: f.get('priority'),
      billable: f.get('billable') === 'on',
      approvalPolicy: f.get('approvalPolicy'),
      checklistTemplateId: text('checklistTemplateId'),
      estimatedMinutes: text('estimatedMinutes') ? Number(text('estimatedMinutes')) : null,
      assigneeIds: f.getAll('assigneeIds').map(String),
      tasks: String(f.get('tasks') ?? '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(photos > 0
        ? {
            requiredEvidence: [
              {
                type: 'photo',
                minimumCount: photos,
                visibility: f.get('photosVisible') === 'on' ? 'customer' : 'internal',
              },
            ],
          }
        : {}),
    };
    if (day && start && end) {
      body.scheduledStart = zonedToUtc(day, `${start}:00`, timeZone).toISOString();
      body.scheduledEnd = zonedToUtc(day, `${end}:00`, timeZone).toISOString();
    }
    const override = text('overrideReason');
    if (override) body.overrideReason = override;
    const answers = Object.fromEntries(
      Object.entries(readCustomFieldValues(f, customFields)).filter(([, v]) => v !== null),
    );
    if (Object.keys(answers).length) body.customFields = answers;

    setBusy(true);
    setError(null);
    try {
      const job = await api.post<Job>('/jobs', body);
      // A full page load: in-app navigation right after a save has proved unreliable.
      window.location.assign(`${doneBase}/${job.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(500, 'INTERNAL_ERROR', tj('error')));
      setBusy(false);
    }
  }

  return (
    <Form id={`${id}-form`} onSubmit={onSubmit} className="space-y-5">
      {aiDraft && <JobDraftPanel onDraft={applyDraft} />}
      {error && !conflict && <Alert tone="error" title={error.message} />}
      {conflict && (
        <ScheduleWarningList
          details={conflict.details}
          timeZone={timeZone}
          names={new Map(staff.map((s) => [s.userId, s.name]))}
        />
      )}

      <section
        className="grid gap-4 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-2"
        aria-label={t('whereSection')}
      >
        <div className="space-y-1">
          <label htmlFor={`${id}-customer`} className="text-sm font-medium">
            {t('customer')}
          </label>
          <select
            id={`${id}-customer`}
            name="customerId"
            required
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            aria-invalid={!!fieldErrors.customerId}
            className={control}
          >
            <option value="">{t('chooseCustomer')}</option>
            {customerOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {customers.length === 0 && (
            <p className="text-xs text-muted-foreground">{t('noCustomers')}</p>
          )}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-site`} className="text-sm font-medium">
            {t('site')}
          </label>
          <select id={`${id}-site`} name="siteId" className={control} disabled={sites.length === 0}>
            <option value="">{t('noSite')}</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} · {s.address}
              </option>
            ))}
          </select>
        </div>
        {customerProjects.length > 0 && (
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor={`${id}-project`} className="text-sm font-medium">
              {t('project')}
            </label>
            <select
              id={`${id}-project`}
              name="projectId"
              defaultValue={
                customerProjects.some((p) => p.id === defaultProjectId) ? defaultProjectId : ''
              }
              className={control}
            >
              <option value="">{t('noProject')}</option>
              {customerProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.number} {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-title`} className="text-sm font-medium">
            {t('title')}
          </label>
          <input id={`${id}-title`} name="title" required maxLength={200} className={control} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-type`} className="text-sm font-medium">
            {t('jobType')}
          </label>
          <select
            id={`${id}-type`}
            value={typeId}
            onChange={(e) => setTypeId(e.target.value)}
            className={control}
          >
            <option value="">{t('noType')}</option>
            {jobTypes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        {/* Re-keyed by job type, so choosing a type fills in its defaults. */}
        <div key={`p-${typeId}`} className="space-y-1">
          <label htmlFor={`${id}-priority`} className="text-sm font-medium">
            {t('priority')}
          </label>
          <select
            id={`${id}-priority`}
            name="priority"
            defaultValue={type?.defaultPriority ?? 'NORMAL'}
            className={control}
          >
            {JOB_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {tj(`priority.${p}`)}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section
        className="grid gap-4 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-4"
        aria-label={t('whenSection')}
      >
        <div className="space-y-1">
          <label htmlFor={`${id}-day`} className="text-sm font-medium">
            {t('day')}
          </label>
          <input id={`${id}-day`} name="day" type="date" className={control} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-start`} className="text-sm font-medium">
            {t('start')}
          </label>
          <input id={`${id}-start`} name="start" type="time" className={control} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-end`} className="text-sm font-medium">
            {t('end')}
          </label>
          <input id={`${id}-end`} name="end" type="time" className={control} />
        </div>
        <div key={`d-${typeId}`} className="space-y-1">
          <label htmlFor={`${id}-minutes`} className="text-sm font-medium">
            {t('estimate')}
          </label>
          <input
            id={`${id}-minutes`}
            name="estimatedMinutes"
            type="number"
            min={1}
            defaultValue={type?.defaultDurationMinutes ?? ''}
            className={control}
          />
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-4">{t('whenHint')}</p>
      </section>

      {canAssign && (
        <fieldset className="space-y-1 rounded-xl border bg-card shadow-card p-4">
          <legend className="px-1 text-sm font-medium">{t('people')}</legend>
          {staff.length === 0 && <p className="text-sm text-muted-foreground">{t('noStaff')}</p>}
          {staff.map((s) => (
            <label key={s.userId} className="flex min-h-touch items-center gap-3 text-sm">
              <input type="checkbox" name="assigneeIds" value={s.userId} className="size-5" />
              <span>
                {s.name}
                <span className="text-muted-foreground">
                  {' '}
                  · {s.branch?.name ?? t('allBranches')}
                </span>
                {s.skills && s.skills.length > 0 && (
                  <span className="block text-xs text-muted-foreground">
                    {s.skills.join(' · ')}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <section
        key={`r-${typeId}`}
        className="grid gap-4 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-2"
        aria-label={t('rulesSection')}
      >
        <div className="space-y-1">
          <label htmlFor={`${id}-checklist`} className="text-sm font-medium">
            {t('checklist')}
          </label>
          <select
            id={`${id}-checklist`}
            name="checklistTemplateId"
            defaultValue={
              checklists.find((c) => c.familyId === type?.checklist?.familyId)?.id ?? ''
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
          <label htmlFor={`${id}-approval`} className="text-sm font-medium">
            {t('approval')}
          </label>
          <select
            id={`${id}-approval`}
            name="approvalPolicy"
            defaultValue={type?.approvalPolicy ?? 'NONE'}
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
          <label htmlFor={`${id}-photos`} className="text-sm font-medium">
            {t('photos')}
          </label>
          <input
            id={`${id}-photos`}
            name="photos"
            type="number"
            min={0}
            max={50}
            defaultValue={type?.requiredEvidence.find((r) => r.type === 'photo')?.minimumCount ?? 0}
            className={control}
          />
        </div>
        <div className="space-y-2 pt-6">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="photosVisible"
              defaultChecked={type?.requiredEvidence.some((r) => r.visibility === 'customer')}
              className="size-5"
            />
            {t('photosVisible')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="billable"
              defaultChecked={type?.billableDefault ?? true}
              className="size-5"
            />
            {t('billable')}
          </label>
        </div>
      </section>

      <section
        className="space-y-4 rounded-xl border bg-card shadow-card p-4"
        aria-label={t('detailsSection')}
      >
        {(['instructions', 'description', 'materials'] as const).map((k) => (
          <div key={k} className="space-y-1">
            <label htmlFor={`${id}-${k}`} className="text-sm font-medium">
              {t(k)}
            </label>
            <textarea id={`${id}-${k}`} name={k} rows={2} maxLength={4000} className={area} />
          </div>
        ))}
        <div className="space-y-1">
          <label htmlFor={`${id}-tasks`} className="text-sm font-medium">
            {t('tasks')}
          </label>
          <textarea
            id={`${id}-tasks`}
            name="tasks"
            rows={3}
            aria-describedby={`${id}-tasks-hint`}
            className={area}
          />
          <p id={`${id}-tasks-hint`} className="text-xs text-muted-foreground">
            {t('tasksHint')}
          </p>
        </div>
      </section>

      {customFields.some((x) => !x.archived) && (
        <section
          className="space-y-3 rounded-xl border bg-card shadow-card p-4"
          aria-label={tc('panelTitle')}
        >
          <h2 className="text-base font-semibold">{tc('panelTitle')}</h2>
          <CustomFieldInputs fields={customFields} errors={error?.fieldErrors()} />
        </section>
      )}

      {conflict && (
        <div className="space-y-1">
          <label htmlFor={`${id}-override`} className="text-sm font-medium">
            {t('overrideReason')}
          </label>
          <textarea
            id={`${id}-override`}
            name="overrideReason"
            required
            minLength={3}
            rows={2}
            className={area}
          />
        </div>
      )}

      <Button type="submit" disabled={busy} aria-busy={busy}>
        {conflict ? t('createAnyway') : t('create')}
      </Button>
    </Form>
  );
}

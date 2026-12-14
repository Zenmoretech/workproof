'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form, useHydrated } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * A new service plan (Release 1.1): repeating visits, weekly on chosen days or
 * monthly on a day. The next two weeks of visits are made as soon as it is saved.
 */
export function ServicePlanForm({
  customers,
  jobTypes,
  staff,
  today,
}: {
  customers: { id: string; name: string }[];
  jobTypes: { id: string; name: string }[];
  /** Empty when the person may not assign people. */
  staff: { userId: string; name: string; skills?: string[] }[];
  today: string;
}) {
  const t = useTranslations('servicePlans');
  const id = useId();
  const hydrated = useHydrated();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [customerId, setCustomerId] = useState('');
  const [sites, setSites] = useState<{ id: string; label: string; status: string }[]>([]);
  const [frequency, setFrequency] = useState<'WEEKLY' | 'MONTHLY'>('WEEKLY');

  useEffect(() => {
    setSites([]);
    if (!customerId) return;
    let live = true;
    api
      .get<{ id: string; label: string; status: string }[]>(`/customers/${customerId}/sites`)
      .then((s) => live && setSites(s.filter((x) => x.status === 'ACTIVE')))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [customerId]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => {
      const v = String(f.get(k) ?? '').trim();
      return v === '' ? null : v;
    };
    const body = {
      customerId: text('customerId'),
      siteId: text('siteId'),
      jobTypeId: text('jobTypeId'),
      title: text('title') ?? '',
      instructions: text('instructions'),
      tasks: String(f.get('tasks') ?? '')
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
      assigneeIds: f.getAll('assigneeIds').map(String),
      frequency,
      interval: Number(f.get('interval') || 1),
      ...(frequency === 'WEEKLY'
        ? { weekdays: f.getAll('weekdays').map(Number) }
        : { dayOfMonth: Number(f.get('dayOfMonth') || 1) }),
      startTime: text('startTime') ?? '09:00',
      durationMinutes: Number(f.get('durationMinutes') || 60),
      startsOn: text('startsOn') ?? today,
      endsOn: text('endsOn'),
    };
    void run(async () => {
      const plan = await api.post<{ id: string }>('/recurring-jobs', body);
      window.location.assign(`/app/service-plans/${plan.id}`);
    });
  }

  const err = (k: string) =>
    fieldErrors[k] ? <p className="text-sm text-destructive">{fieldErrors[k]}</p> : null;

  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card p-5 shadow-card">
      <h2 className="text-base font-semibold">{t('newTitle')}</h2>
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-title`} className="text-sm font-medium">
            {t('name')}
          </label>
          <input
            id={`${id}-title`}
            name="title"
            required
            maxLength={200}
            placeholder={t('namePlaceholder')}
            className={control}
          />
          {err('title')}
        </div>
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
            className={control}
          >
            <option value="">{t('chooseCustomer')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {err('customerId')}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-site`} className="text-sm font-medium">
            {t('site')}
          </label>
          <select id={`${id}-site`} name="siteId" className={control} disabled={!sites.length}>
            <option value="">{t('noSite')}</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-type`} className="text-sm font-medium">
            {t('jobType')}
          </label>
          <select id={`${id}-type`} name="jobTypeId" className={control}>
            <option value="">{t('noJobType')}</option>
            {jobTypes.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-frequency`} className="text-sm font-medium">
            {t('repeats')}
          </label>
          <select
            id={`${id}-frequency`}
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as 'WEEKLY' | 'MONTHLY')}
            className={control}
          >
            <option value="WEEKLY">{t('frequency.WEEKLY')}</option>
            <option value="MONTHLY">{t('frequency.MONTHLY')}</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-interval`} className="text-sm font-medium">
            {t(frequency === 'WEEKLY' ? 'everyWeeks' : 'everyMonths')}
          </label>
          <input
            id={`${id}-interval`}
            name="interval"
            type="number"
            min={1}
            max={52}
            defaultValue={1}
            className={control}
          />
        </div>
        {frequency === 'WEEKLY' ? (
          <fieldset className="space-y-1 sm:col-span-2">
            <legend className="text-sm font-medium">{t('onDays')}</legend>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d) => (
                <label
                  key={d}
                  className="flex min-h-touch items-center gap-2 rounded-lg border px-3 text-sm"
                >
                  <input
                    type="checkbox"
                    name="weekdays"
                    value={d}
                    defaultChecked={d === 1}
                    className="size-5"
                  />
                  {t(`weekday.${d}`)}
                </label>
              ))}
            </div>
            {err('weekdays')}
          </fieldset>
        ) : (
          <div className="space-y-1">
            <label htmlFor={`${id}-dom`} className="text-sm font-medium">
              {t('dayOfMonth')}
            </label>
            <input
              id={`${id}-dom`}
              name="dayOfMonth"
              type="number"
              min={1}
              max={28}
              defaultValue={1}
              aria-describedby={`${id}-dom-hint`}
              className={control}
            />
            <p id={`${id}-dom-hint`} className="text-xs text-muted-foreground">
              {t('dayOfMonthHint')}
            </p>
            {err('dayOfMonth')}
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor={`${id}-time`} className="text-sm font-medium">
            {t('startTime')}
          </label>
          <input
            id={`${id}-time`}
            name="startTime"
            type="time"
            required
            defaultValue="09:00"
            className={control}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-duration`} className="text-sm font-medium">
            {t('duration')}
          </label>
          <input
            id={`${id}-duration`}
            name="durationMinutes"
            type="number"
            min={5}
            max={1440}
            defaultValue={60}
            className={control}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-starts`} className="text-sm font-medium">
            {t('startsOn')}
          </label>
          <input
            id={`${id}-starts`}
            name="startsOn"
            type="date"
            required
            defaultValue={today}
            className={control}
          />
          {err('startsOn')}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-ends`} className="text-sm font-medium">
            {t('endsOn')}
          </label>
          <input id={`${id}-ends`} name="endsOn" type="date" className={control} />
          {err('endsOn')}
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-instructions`} className="text-sm font-medium">
            {t('instructions')}
          </label>
          <textarea
            id={`${id}-instructions`}
            name="instructions"
            maxLength={4000}
            rows={2}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-tasks`} className="text-sm font-medium">
            {t('tasks')}
          </label>
          <textarea
            id={`${id}-tasks`}
            name="tasks"
            rows={3}
            aria-describedby={`${id}-tasks-hint`}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
          <p id={`${id}-tasks-hint`} className="text-xs text-muted-foreground">
            {t('tasksHint')}
          </p>
        </div>
        {staff.length > 0 && (
          <fieldset className="space-y-1 sm:col-span-2">
            <legend className="text-sm font-medium">{t('people')}</legend>
            {staff.map((s) => (
              <label key={s.userId} className="flex min-h-touch items-center gap-3 text-sm">
                <input type="checkbox" name="assigneeIds" value={s.userId} className="size-5" />
                <span>
                  {s.name}
                  {s.skills && s.skills.length > 0 && (
                    <span className="text-muted-foreground"> · {s.skills.join(', ')}</span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('horizonNote')}</p>
      <Button type="submit" disabled={!hydrated || busy} aria-busy={busy}>
        {t('create')}
      </Button>
    </Form>
  );
}

/** Pause or resume a plan. Visits already made stay as they are. */
export function ServicePlanToggle({
  planId,
  active,
  version,
}: {
  planId: string;
  active: boolean;
  version: number;
}) {
  const t = useTranslations('servicePlans');
  const hydrated = useHydrated();
  const { busy, formError, run } = useApiForm();
  function toggle() {
    void run(async () => {
      await api.patch(`/recurring-jobs/${planId}`, { active: !active, version });
      window.location.reload();
    });
  }
  return (
    <div className="space-y-2">
      {formError && <Alert tone="error" title={formError} />}
      <Button
        variant={active ? 'outline' : 'primary'}
        onClick={toggle}
        disabled={!hydrated || busy}
        aria-busy={busy}
      >
        {t(active ? 'pause' : 'resume')}
      </Button>
    </div>
  );
}

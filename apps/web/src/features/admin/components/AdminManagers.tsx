'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { MODULE_KEYS } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      window.location.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error');
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export interface PlanView {
  id: string;
  key: string;
  name: string;
  priceMonthly: string;
  currency: string;
  limits: { users?: number | null; jobsPerMonth?: number | null; storageGb?: number | null };
  modules: string[];
  active: boolean;
}

/** Suspend / reactivate with a reason, and set the plan (platform staff). */
export function TenantActions({
  tenantId,
  status,
  plans,
}: {
  tenantId: string;
  status: string;
  plans: PlanView[];
}) {
  const t = useTranslations('admin.tenants');
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-2">
      {error && <Alert tone="error" title={error} />}
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
          void run(() =>
            api.post(
              `/admin/tenants/${tenantId}/${status === 'ACTIVE' ? 'suspend' : 'reactivate'}`,
              { reason },
            ),
          );
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <label className="flex-1 space-y-1 text-xs font-medium">
          <span>{t('reason')}</span>
          <input name="reason" required minLength={3} className={control} />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          {t(status === 'ACTIVE' ? 'suspend' : 'reactivate')}
        </Button>
      </Form>
      {plans.length > 0 && (
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(() =>
              api.put(`/admin/tenants/${tenantId}/subscription`, {
                planId: f.get('planId'),
                status: f.get('status'),
                currentPeriodEnd: new Date(`${f.get('end')}T00:00:00Z`).toISOString(),
              }),
            );
          }}
          className="grid gap-2 sm:grid-cols-4"
        >
          <label className="space-y-1 text-xs font-medium">
            <span>{t('plan')}</span>
            <select name="planId" className={control}>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('subStatus')}</span>
            <select name="status" className={control}>
              {['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED'].map((s) => (
                <option key={s} value={s}>
                  {t(`sub.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">
            <span>{t('periodEnd')}</span>
            <input name="end" type="date" required className={control} />
          </label>
          <div className="flex items-end">
            <Button type="submit" variant="outline" disabled={busy}>
              {t('setPlan')}
            </Button>
          </div>
        </Form>
      )}
    </div>
  );
}

/**
 * Legal hold (spec §7): while on, nothing of the company is deleted
 * automatically, including the whole account after it closes. Needs a reason.
 */
export function LegalHoldForm({ tenantId, on }: { tenantId: string; on: boolean }) {
  const t = useTranslations('admin.tenants');
  const { busy, error, run } = useRun();
  return (
    <div className="space-y-2">
      {error && <Alert tone="error" title={error} />}
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
          void run(() => api.post(`/admin/tenants/${tenantId}/legal-hold`, { on: !on, reason }));
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <label className="flex-1 space-y-1 text-xs font-medium">
          <span>{t('legalHoldReason')}</span>
          <input name="reason" required minLength={3} className={control} />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          {t(on ? 'legalHoldOff' : 'legalHoldOn')}
        </Button>
      </Form>
    </div>
  );
}

/** Create or edit a plan: price, limits and modules. */
export function PlanForm({ plan }: { plan?: PlanView }) {
  const t = useTranslations('admin.plans');
  const tm = useTranslations('modules');
  const { busy, error, run } = useRun();
  const num = (v: FormDataEntryValue | null) => (String(v ?? '').trim() ? Number(v) : null);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      key: String(f.get('key') ?? '').trim(),
      name: String(f.get('name') ?? '').trim(),
      priceMonthly: String(f.get('price') ?? '').trim(),
      currency: String(f.get('currency') ?? '')
        .trim()
        .toUpperCase(),
      limits: {
        users: num(f.get('users')),
        jobsPerMonth: num(f.get('jobs')),
        storageGb: num(f.get('storage')),
      },
      modules: f.getAll('modules').map(String),
      active: f.get('active') === 'on',
    };
    void run(() =>
      plan ? api.put(`/admin/plans/${plan.id}`, body) : api.post('/admin/plans', body),
    );
  }
  return (
    <Form onSubmit={onSubmit} className="grid gap-2 rounded-md border p-3 sm:grid-cols-4">
      {error && (
        <div className="sm:col-span-4">
          <Alert tone="error" title={error} />
        </div>
      )}
      <label className="space-y-1 text-xs font-medium">
        <span>{t('key')}</span>
        <input name="key" required defaultValue={plan?.key} className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('name')}</span>
        <input name="name" required defaultValue={plan?.name} className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('price')}</span>
        <input
          name="price"
          required
          inputMode="decimal"
          defaultValue={plan?.priceMonthly}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('currency')}</span>
        <input
          name="currency"
          required
          maxLength={3}
          defaultValue={plan?.currency ?? 'USD'}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('users')}</span>
        <input
          name="users"
          type="number"
          min={1}
          defaultValue={plan?.limits.users ?? ''}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('jobs')}</span>
        <input
          name="jobs"
          type="number"
          min={1}
          defaultValue={plan?.limits.jobsPerMonth ?? ''}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('storage')}</span>
        <input
          name="storage"
          type="number"
          min={1}
          defaultValue={plan?.limits.storageGb ?? ''}
          className={control}
        />
      </label>
      <label className="flex items-end gap-2 text-sm">
        <input
          type="checkbox"
          name="active"
          defaultChecked={plan?.active ?? true}
          className="size-5"
        />
        {t('active')}
      </label>
      <fieldset className="flex flex-wrap gap-3 sm:col-span-4">
        <legend className="text-xs font-medium">{t('modules')}</legend>
        {MODULE_KEYS.filter((m) => m !== 'core').map((m) => (
          <label key={m} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              name="modules"
              value={m}
              defaultChecked={plan?.modules.includes(m)}
              className="size-4"
            />
            {tm(m)}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={busy}>
          {t('save')}
        </Button>
      </div>
    </Form>
  );
}

export function FlagForm({
  flagKey,
  description,
  enabled,
  tenantIds,
}: {
  flagKey?: string;
  description?: string;
  enabled?: boolean;
  tenantIds?: string[];
}) {
  const t = useTranslations('admin.flags');
  const { busy, error, run } = useRun();
  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const key = String(f.get('key') ?? '').trim();
        void run(() =>
          api.put(`/admin/feature-flags/${key}`, {
            description: String(f.get('description') ?? '').trim(),
            enabled: f.get('enabled') === 'on',
            tenantIds: String(f.get('tenantIds') ?? '')
              .split(/[\s,]+/)
              .filter(Boolean),
          }),
        );
      }}
      className="grid gap-2 sm:grid-cols-4"
    >
      {error && (
        <div className="sm:col-span-4">
          <Alert tone="error" title={error} />
        </div>
      )}
      <label className="space-y-1 text-xs font-medium">
        <span>{t('key')}</span>
        <input
          name="key"
          required
          defaultValue={flagKey}
          readOnly={!!flagKey}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('about')}</span>
        <input name="description" required defaultValue={description} className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('tenants')}</span>
        <input name="tenantIds" defaultValue={tenantIds?.join(', ')} className={control} />
      </label>
      <div className="flex items-end gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={enabled} className="size-5" />
          {t('everyone')}
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          {t('save')}
        </Button>
      </div>
    </Form>
  );
}

/** Request, approve (by a second admin), revoke and use support access. */
export function SupportAccessActions({
  tenants,
  pending,
}: {
  tenants: { id: string; name: string }[];
  pending?: { id: string; canDecide: boolean; active: boolean };
}) {
  const t = useTranslations('admin.support');
  const { busy, error, run } = useRun();
  if (pending) {
    return (
      <div className="flex flex-wrap gap-2">
        {error && <Alert tone="error" title={error} />}
        {pending.canDecide && (
          <>
            <Button
              className="h-9"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  api.post(`/admin/support-access/${pending.id}/decision`, { approve: true }),
                )
              }
            >
              {t('approve')}
            </Button>
            <Button
              variant="outline"
              className="h-9"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  api.post(`/admin/support-access/${pending.id}/decision`, { approve: false }),
                )
              }
            >
              {t('reject')}
            </Button>
          </>
        )}
        {pending.active && (
          <Button
            variant="outline"
            className="h-9"
            disabled={busy}
            onClick={() => void run(() => api.post(`/admin/support-access/${pending.id}/revoke`))}
          >
            {t('revoke')}
          </Button>
        )}
      </div>
    );
  }
  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(() =>
          api.post('/admin/support-access', {
            tenantId: f.get('tenantId'),
            reason: String(f.get('reason') ?? '').trim(),
            hours: Number(f.get('hours') ?? 1),
          }),
        );
      }}
      className="grid gap-2 rounded-md border p-3 sm:grid-cols-4"
    >
      {error && (
        <div className="sm:col-span-4">
          <Alert tone="error" title={error} />
        </div>
      )}
      <label className="space-y-1 text-xs font-medium">
        <span>{t('company')}</span>
        <select name="tenantId" className={control}>
          {tenants.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-xs font-medium sm:col-span-2">
        <span>{t('reason')}</span>
        <input name="reason" required minLength={3} className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('hours')}</span>
        <select name="hours" className={control}>
          {[1, 2, 3, 4].map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
      </label>
      <div>
        <Button type="submit" disabled={busy}>
          {t('request')}
        </Button>
      </div>
    </Form>
  );
}

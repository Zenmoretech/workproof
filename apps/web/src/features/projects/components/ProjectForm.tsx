'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { PROJECT_STATUSES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';

export interface Project {
  id: string;
  number: string;
  name: string;
  description: string | null;
  status: (typeof PROJECT_STATUSES)[number];
  customer: { id: string; name: string };
  site: { id: string; label: string; address: string } | null;
  startDate: string | null;
  endDate: string | null;
  budget: string | null;
  currency: string;
  version: number;
}

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

/**
 * Create a project, or change one. Edits carry the version the page loaded, so a
 * copy that someone else changed in the meantime is refused, not saved over theirs.
 */
export function ProjectForm({
  customers,
  project,
  currency,
}: {
  customers: { id: string; name: string }[];
  project?: Project;
  currency: string;
}) {
  const t = useTranslations('projects');
  const ts = useTranslations('projects.status');
  const id = useId();
  const [customerId, setCustomerId] = useState(project?.customer.id ?? '');
  const [sites, setSites] = useState<
    { id: string; label: string; address: string; status: string }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fieldErrors = error?.fieldErrors() ?? {};

  useEffect(() => {
    setSites([]);
    if (!customerId) return;
    let live = true;
    api
      .get<{ id: string; label: string; address: string; status: string }[]>(
        `/customers/${customerId}/sites`,
      )
      .then((s) => live && setSites(s.filter((x) => x.status === 'ACTIVE')))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [customerId]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '').trim() || null;
    const body: Record<string, unknown> = {
      siteId: text('siteId'),
      name: text('name') ?? '',
      description: text('description'),
      startDate: text('startDate'),
      endDate: text('endDate'),
      budget: text('budget'),
      ...(project
        ? { status: f.get('status'), version: project.version }
        : { customerId, status: f.get('status') }),
    };
    setBusy(true);
    setError(null);
    try {
      const saved = project
        ? await api.patch<Project>(`/projects/${project.id}`, body)
        : await api.post<Project>('/projects', body);
      // A full load: the page then shows exactly what was saved.
      window.location.assign(`/app/projects/${saved.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', t('error')));
      setBusy(false);
    }
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-4">
      <h2 className="text-base font-semibold">{project ? t('edit') : t('new')}</h2>
      {error && <Alert tone="error" title={error.message} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('customer')}</span>
          <select
            required
            disabled={!!project}
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className={control}
          >
            <option value="">{t('chooseCustomer')}</option>
            {(project ? [project.customer] : customers).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('site')}</span>
          <select
            name="siteId"
            key={sites.length}
            defaultValue={project?.site?.id ?? ''}
            disabled={sites.length === 0}
            className={control}
          >
            <option value="">{t('noSite')}</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} · {s.address}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">
          <span className="block">{t('name')}</span>
          <input
            id={`${id}-name`}
            name="name"
            required
            maxLength={200}
            defaultValue={project?.name}
            aria-invalid={!!fieldErrors.name}
            className={control}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('statusLabel')}</span>
          <select name="status" defaultValue={project?.status ?? 'PLANNED'} className={control}>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ts(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('budget', { currency: project?.currency ?? currency })}</span>
          <input
            name="budget"
            inputMode="decimal"
            defaultValue={project?.budget ?? ''}
            aria-invalid={!!fieldErrors.budget}
            className={control}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('startDate')}</span>
          <input
            type="date"
            name="startDate"
            defaultValue={project?.startDate ?? ''}
            className={control}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('endDate')}</span>
          <input
            type="date"
            name="endDate"
            defaultValue={project?.endDate ?? ''}
            aria-invalid={!!fieldErrors.endDate}
            className={control}
          />
        </label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">
          <span className="block">{t('details')}</span>
          <textarea
            name="description"
            rows={3}
            maxLength={4000}
            defaultValue={project?.description ?? ''}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
        </label>
      </div>
      <Button type="submit" disabled={busy || !customerId} aria-busy={busy}>
        {project ? t('save') : t('create')}
      </Button>
    </Form>
  );
}

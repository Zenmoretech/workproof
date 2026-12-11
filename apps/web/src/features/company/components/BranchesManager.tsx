'use client';

import { Building2, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Field, Input, Select } from '@/components/ui/field';
import { api } from '@/lib/api-client';
import { useConfirmedList } from '@/lib/use-confirmed-list';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Branch } from '../types';

/** Settings → Branches (spec F1): list, add, rename, deactivate. */
export function BranchesManager({
  branches,
  canManage,
}: {
  branches: Branch[];
  canManage: boolean;
}) {
  const t = useTranslations('settingsBranches');
  const [editing, setEditing] = useState<string | null>(null);
  const list = useConfirmedList(branches);

  return (
    <div className="max-w-2xl space-y-6">
      {canManage && <AddBranchForm onSaved={list.upsert} />}
      {list.items.length === 0 ? (
        <EmptyState icon={Building2} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {list.items.map((b) =>
            editing === b.id ? (
              <li key={b.id} className="p-4">
                <EditBranchForm branch={b} onSaved={list.upsert} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={b.id} className="flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{b.name}</p>
                  {b.address && <p className="text-sm text-muted-foreground">{b.address}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {b.status === 'ACTIVE' ? t('active') : t('inactive')}
                    {b.timezone ? ` · ${b.timezone.replace(/_/g, ' ')}` : ''}
                  </p>
                </div>
                {canManage && (
                  <Button variant="ghost" size="sm" onClick={() => setEditing(b.id)}>
                    <Pencil aria-hidden className="size-4" />
                    {t('edit')}
                    <span className="sr-only">{b.name}</span>
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function AddBranchForm({ onSaved }: { onSaved: (b: Branch) => void }) {
  const t = useTranslations('settingsBranches');
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void run(async () => {
      const created = await api.post<Branch>('/branches', {
        name: f.get('name'),
        address: (f.get('address') as string) || undefined,
      });
      onSaved(created);
      form.reset();
      router.refresh();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-3 rounded-xl border bg-card shadow-card p-4">
      <h2 className="text-sm font-semibold">{t('addTitle')}</h2>
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('name')} error={fieldErrors.name}>
          {(a) => (
            <Input
              id={a.id}
              name="name"
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('address')} error={fieldErrors.address}>
          {(a) => (
            <Input
              id={a.id}
              name="address"
              autoComplete="street-address"
              aria-invalid={a.invalid}
            />
          )}
        </Field>
      </div>
      <Button type="submit" disabled={busy} aria-busy={busy}>
        {t('add')}
      </Button>
    </Form>
  );
}

function EditBranchForm({
  branch,
  onSaved,
  onDone,
}: {
  branch: Branch;
  onSaved: (b: Branch) => void;
  onDone: () => void;
}) {
  const t = useTranslations('settingsBranches');
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      const updated = await api.patch<Branch>(`/branches/${branch.id}`, {
        name: f.get('name'),
        address: (f.get('address') as string) || null,
        status: f.get('status'),
      });
      onSaved(updated);
      onDone();
      router.refresh();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-3">
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('name')} error={fieldErrors.name}>
          {(a) => (
            <Input
              id={a.id}
              name="name"
              defaultValue={branch.name}
              required
              aria-invalid={a.invalid}
            />
          )}
        </Field>
        <Field label={t('address')} error={fieldErrors.address}>
          {(a) => <Input id={a.id} name="address" defaultValue={branch.address ?? ''} />}
        </Field>
        <Field label={t('status')}>
          {(a) => (
            <Select id={a.id} name="status" defaultValue={branch.status}>
              <option value="ACTIVE">{t('active')}</option>
              <option value="INACTIVE">{t('inactive')}</option>
            </Select>
          )}
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('save')}
        </Button>
        <Button variant="outline" onClick={onDone} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

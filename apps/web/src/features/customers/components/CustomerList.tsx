'use client';

import { Building2, Download, Plus, Search, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Form, useHydrated } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Customer, CustomerSummary } from '../types';
import { CustomerFields, readCustomerFields } from './CustomerFields';
import {
  CustomFieldInputs,
  readCustomFieldValues,
} from '@/features/custom-fields/components/CustomFieldInputs';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import { CustomerStatusBadge } from './CustomerStatusBadge';

/** Customers list (spec F3: /app/customers): search, filter, add, export. */
export function CustomerList({
  customers,
  canCreate,
  canExport,
  customFields = [],
}: {
  customers: CustomerSummary[];
  canCreate: boolean;
  canExport: boolean;
  /** The company's own customer fields, asked for when adding a customer. */
  customFields?: CustomFieldDef[];
}) {
  const t = useTranslations('customers');
  const tType = useTranslations('customers.type');
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useHydrated();
  const [adding, setAdding] = useState(false);

  function setFilter(key: 'q' | 'status' | 'type', value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`?${next.toString()}`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {canCreate && !adding && (
          <Button onClick={() => setAdding(true)} disabled={!hydrated}>
            <Plus aria-hidden className="size-4" />
            {t('add')}
          </Button>
        )}
        {canExport && (
          // A plain link: the browser downloads the CSV with the session cookie.
          <a
            href="/api/v1/customers/export"
            className="inline-flex h-touch items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            <Download aria-hidden className="size-4" />
            {t('exportCsv')}
          </a>
        )}
      </div>

      {adding && <AddCustomerForm customFields={customFields} onCancel={() => setAdding(false)} />}

      <div className="flex flex-wrap gap-3">
        {/* A plain GET form: searching works even before JavaScript has loaded. */}
        <form
          role="search"
          className="relative min-w-56 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', String(new FormData(e.currentTarget).get('q') ?? ''));
          }}
        >
          <label htmlFor="customer-search" className="sr-only">
            {t('search')}
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id="customer-search"
            name="q"
            type="search"
            defaultValue={params.get('q') ?? ''}
            placeholder={t('search')}
            className="pl-9"
          />
        </form>
        <label htmlFor="customer-type" className="sr-only">
          {t('typeFilter')}
        </label>
        <Select
          id="customer-type"
          className="w-auto"
          value={params.get('type') ?? ''}
          disabled={!hydrated}
          onChange={(e) => setFilter('type', e.target.value)}
        >
          <option value="">{t('allTypes')}</option>
          <option value="BUSINESS">{tType('BUSINESS')}</option>
          <option value="INDIVIDUAL">{tType('INDIVIDUAL')}</option>
        </Select>
        <label htmlFor="customer-status" className="sr-only">
          {t('statusFilter')}
        </label>
        <Select
          id="customer-status"
          className="w-auto"
          value={params.get('status') ?? 'ACTIVE'}
          disabled={!hydrated}
          onChange={(e) =>
            setFilter('status', e.target.value === 'ACTIVE' ? '' : e.target.value || 'ALL')
          }
        >
          <option value="ACTIVE">{t('showActive')}</option>
          <option value="INACTIVE">{t('showArchived')}</option>
          <option value="ALL">{t('showAll')}</option>
        </Select>
      </div>

      {customers.length === 0 ? (
        <EmptyState icon={Building2} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {customers.map((c) => (
            <li key={c.id}>
              <Link
                href={`/app/customers/${c.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-muted/50"
              >
                {c.customerType === 'INDIVIDUAL' ? (
                  <User aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                ) : (
                  <Building2 aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {tType(c.customerType)}
                    {c.primaryContact ? ` · ${c.primaryContact}` : ''}
                    {` · ${t('siteCount', { count: c.siteCount })}`}
                  </p>
                </div>
                <CustomerStatusBadge status={c.status} anonymized={c.anonymized} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddCustomerForm({
  onCancel,
  customFields,
}: {
  onCancel: () => void;
  customFields: CustomFieldDef[];
}) {
  const t = useTranslations('customers');
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fields = readCustomerFields(form);
    const answers = Object.fromEntries(
      Object.entries(readCustomFieldValues(form, customFields)).filter(([, v]) => v !== null),
    );
    void run(async () => {
      const created = await api.post<Customer>('/customers', {
        ...fields,
        ...(Object.keys(answers).length ? { customFields: answers } : {}),
      });
      // Straight to the new customer, where sites and contacts are added. A full page
      // load: in-app navigation right after a save has proved unreliable.
      window.location.assign(`/app/customers/${created.id}`);
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-5">
      <h2 className="text-base font-semibold">{t('addTitle')}</h2>
      {formError && <Alert tone="error" title={formError} />}
      <CustomerFields errors={fieldErrors} />
      <CustomFieldInputs fields={customFields} errors={fieldErrors} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('create')}
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

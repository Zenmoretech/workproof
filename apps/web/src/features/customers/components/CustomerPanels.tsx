'use client';

import { Download, MapPin, Pencil, Plus, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/shared/Alert';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Form, useHydrated } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useConfirmedList } from '@/lib/use-confirmed-list';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Contact, Customer, Note, Site } from '../types';
import { CustomerFields, readCustomerFields } from './CustomerFields';

function Panel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-xl border bg-card shadow-card p-5" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const text = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? '').trim();
  return v === '' ? null : v;
};

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export function ProfilePanel({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const t = useTranslations('customers.detail');
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [saved, setSaved] = useState(false);
  const editable = canEdit && !customer.anonymized;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = readCustomerFields(new FormData(e.currentTarget));
    const changes = Object.fromEntries(
      Object.entries(next).filter(
        ([k, v]) => v !== (customer as unknown as Record<string, unknown>)[k],
      ),
    );
    setSaved(false);
    if (Object.keys(changes).length === 0) return setSaved(true);
    void run(async () => {
      await api.patch(`/customers/${customer.id}`, changes);
      setSaved(true);
      router.refresh();
    });
  }

  function setStatus(status: 'ACTIVE' | 'INACTIVE') {
    void run(async () => {
      await api.patch(`/customers/${customer.id}`, { status });
      // Status shows in the page header, which is redrawn on the server.
      window.location.reload();
    });
  }

  return (
    <Panel
      title={t('profile')}
      action={
        editable ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setStatus(customer.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
          >
            {customer.status === 'ACTIVE' ? t('archive') : t('reactivate')}
          </Button>
        ) : undefined
      }
    >
      {customer.anonymized && <Alert tone="info" title={t('anonymizedNote')} />}
      {formError && <Alert tone="error" title={formError} />}
      {saved && <Alert tone="success" title={t('saved')} />}
      <Form onSubmit={onSubmit} disabled={!editable} className="space-y-4">
        <CustomerFields customer={customer} errors={fieldErrors} />
        {editable && (
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('save')}
          </Button>
        )}
      </Form>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export function ContactsPanel({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const hydrated = useHydrated();
  const t = useTranslations('customers.contacts');
  const list = useConfirmedList(customer.contacts);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const editable = canEdit && !customer.anonymized;

  const items = list.items;

  // Making one contact primary un-marks the others (the API does the same).
  function saved(c: Contact) {
    if (c.isPrimary) {
      for (const other of list.items) {
        if (other.id !== c.id && other.isPrimary) list.upsert({ ...other, isPrimary: false });
      }
    }
    list.upsert(c);
    setEditing(null);
  }

  return (
    <Panel
      title={t('title')}
      action={
        editable && editing === null ? (
          <Button
            size="sm"
            variant="outline"
            // Disabled until the page is ready, so an early tap is never lost.
            disabled={!hydrated}
            onClick={() => setEditing('new')}
          >
            <Plus aria-hidden className="size-4" />
            {t('add')}
          </Button>
        ) : undefined
      }
    >
      {editing === 'new' && (
        <ContactForm customerId={customer.id} onSaved={saved} onCancel={() => setEditing(null)} />
      )}
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y">
          {items.map((c) =>
            editing === c.id ? (
              <li key={c.id} className="py-3">
                <ContactForm
                  customerId={customer.id}
                  contact={c}
                  onSaved={saved}
                  onCancel={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={c.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex items-center gap-2 font-medium">
                    {c.name}
                    {c.isPrimary && (
                      <span className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-xs font-normal text-accent-foreground">
                        <Star aria-hidden className="size-3" />
                        {t('primary')}
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground">
                    {[c.jobTitle, c.email, c.phone].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                {editable && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c.id)}>
                    <Pencil aria-hidden className="size-4" />
                    {t('edit')}
                    <span className="sr-only"> {c.name}</span>
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </Panel>
  );
}

function ContactForm({
  customerId,
  contact,
  onSaved,
  onCancel,
}: {
  customerId: string;
  contact?: Contact;
  onSaved: (c: Contact) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('customers.contacts');
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      name: String(f.get('name') ?? '').trim(),
      email: text(f, 'email'),
      phone: text(f, 'phone'),
      jobTitle: text(f, 'jobTitle'),
      // New contacts: only send 'primary' when ticked, so the first contact becomes
      // primary automatically. Edits: always send the box's state.
      isPrimary: f.get('isPrimary') === 'on' ? true : contact ? false : undefined,
    };
    void run(async () => {
      onSaved(
        contact
          ? await api.patch<Contact>(`/customers/${customerId}/contacts/${contact.id}`, body)
          : await api.post<Contact>(`/customers/${customerId}/contacts`, body),
      );
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-3 rounded-md bg-muted/40 p-4">
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('name')} error={fieldErrors.name}>
          {(a) => (
            <Input
              id={a.id}
              name="name"
              defaultValue={contact?.name}
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('jobTitle')}>
          {(a) => <Input id={a.id} name="jobTitle" defaultValue={contact?.jobTitle ?? ''} />}
        </Field>
        <Field label={t('email')} error={fieldErrors.email}>
          {(a) => (
            <Input
              id={a.id}
              name="email"
              type="email"
              defaultValue={contact?.email ?? ''}
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('phone')} error={fieldErrors.phone}>
          {(a) => (
            <Input
              id={a.id}
              name="phone"
              type="tel"
              defaultValue={contact?.phone ?? ''}
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="isPrimary"
          defaultChecked={contact?.isPrimary}
          className="size-4 accent-primary"
        />
        {t('makePrimary')}
      </label>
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

// ---------------------------------------------------------------------------
// Sites (several service addresses)
// ---------------------------------------------------------------------------

export function SitesPanel({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const hydrated = useHydrated();
  const t = useTranslations('customers.sites');
  const list = useConfirmedList(customer.sites);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const editable = canEdit && !customer.anonymized;

  function saved(s: Site) {
    list.upsert(s);
    setEditing(null);
  }

  return (
    <Panel
      title={t('title')}
      action={
        editable && editing === null ? (
          <Button
            size="sm"
            variant="outline"
            // Disabled until the page is ready, so an early tap is never lost.
            disabled={!hydrated}
            onClick={() => setEditing('new')}
          >
            <Plus aria-hidden className="size-4" />
            {t('add')}
          </Button>
        ) : undefined
      }
    >
      {editing === 'new' && (
        <SiteForm customerId={customer.id} onSaved={saved} onCancel={() => setEditing(null)} />
      )}
      {list.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="divide-y">
          {list.items.map((s) =>
            editing === s.id ? (
              <li key={s.id} className="py-3">
                <SiteForm
                  customerId={customer.id}
                  site={s}
                  onSaved={saved}
                  onCancel={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={s.id} className="flex items-start gap-3 py-3">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {s.label}
                    {s.status === 'INACTIVE' && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        ({t('closed')})
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground">{s.address}</p>
                  {s.accessNotes && (
                    <p className="mt-1 text-muted-foreground">
                      {t('accessShort', { notes: s.accessNotes })}
                    </p>
                  )}
                  {s.latitude && s.longitude && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${s.latitude}&mlon=${s.longitude}#map=17/${s.latitude}/${s.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block text-primary underline"
                    >
                      {t('map')}
                    </a>
                  )}
                </div>
                {editable && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s.id)}>
                    <Pencil aria-hidden className="size-4" />
                    {t('edit')}
                    <span className="sr-only"> {s.label}</span>
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </Panel>
  );
}

function SiteForm({
  customerId,
  site,
  onSaved,
  onCancel,
}: {
  customerId: string;
  site?: Site;
  onSaved: (s: Site) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('customers.sites');
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lat = text(f, 'latitude');
    const lng = text(f, 'longitude');
    const body: Record<string, unknown> = {
      label: String(f.get('label') ?? '').trim(),
      address: String(f.get('address') ?? '').trim(),
      latitude: lat === null ? null : Number(lat),
      longitude: lng === null ? null : Number(lng),
      accessNotes: text(f, 'accessNotes'),
    };
    if (site) body.status = f.get('open') === 'on' ? 'ACTIVE' : 'INACTIVE';
    void run(async () => {
      onSaved(
        site
          ? await api.patch<Site>(`/customers/${customerId}/sites/${site.id}`, body)
          : await api.post<Site>(`/customers/${customerId}/sites`, body),
      );
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-3 rounded-md bg-muted/40 p-4">
      {formError && <Alert tone="error" title={formError} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('label')} hint={t('labelHint')} error={fieldErrors.label}>
          {(a) => (
            <Input
              id={a.id}
              name="label"
              defaultValue={site?.label}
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
              defaultValue={site?.address}
              required
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('latitude')} error={fieldErrors.latitude}>
          {(a) => (
            <Input
              id={a.id}
              name="latitude"
              inputMode="decimal"
              defaultValue={site?.latitude ?? ''}
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
        <Field label={t('longitude')} hint={t('coordsHint')} error={fieldErrors.longitude}>
          {(a) => (
            <Input
              id={a.id}
              name="longitude"
              inputMode="decimal"
              defaultValue={site?.longitude ?? ''}
              aria-invalid={a.invalid}
              aria-describedby={a.describedBy}
            />
          )}
        </Field>
      </div>
      <Field label={t('accessNotes')} hint={t('accessHint')} error={fieldErrors.accessNotes}>
        {(a) => (
          <Input
            id={a.id}
            name="accessNotes"
            defaultValue={site?.accessNotes ?? ''}
            aria-describedby={a.describedBy}
          />
        )}
      </Field>
      {site && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="open"
            defaultChecked={site.status === 'ACTIVE'}
            className="size-4 accent-primary"
          />
          {t('open')}
        </label>
      )}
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

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export function NotesPanel({
  customerId,
  notes,
  canAdd,
}: {
  customerId: string;
  notes: Note[];
  canAdd: boolean;
}) {
  const t = useTranslations('customers.notes');
  const format = useFormatter();
  const list = useConfirmedList(notes);
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = String(new FormData(form).get('body') ?? '').trim();
    void run(async () => {
      list.upsert(await api.post<Note>(`/customers/${customerId}/notes`, { body }));
      form.reset();
    });
  }

  return (
    <Panel title={t('title')}>
      {canAdd && (
        <Form onSubmit={onSubmit} className="space-y-2">
          {formError && <Alert tone="error" title={formError} />}
          <Field label={t('add')} hint={t('hint')} error={fieldErrors.body}>
            {(a) => (
              <textarea
                id={a.id}
                name="body"
                rows={3}
                maxLength={4000}
                required
                aria-invalid={a.invalid}
                aria-describedby={a.describedBy}
                className="w-full rounded-md border border-input bg-background p-3 text-base"
              />
            )}
          </Field>
          <Button type="submit" size="sm" disabled={busy} aria-busy={busy}>
            {t('save')}
          </Button>
        </Form>
      )}
      {list.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ol className="space-y-3">
          {list.items.map((n) => (
            <li key={n.id} className="rounded-md bg-muted/40 p-3 text-sm">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {n.authorName ?? t('unknownAuthor')} ·{' '}
                <time dateTime={n.createdAt}>
                  {format.dateTime(new Date(n.createdAt), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Personal data: export for an access request, anonymise on request
// ---------------------------------------------------------------------------

export function DataPanel({
  customer,
  canExport,
  canAnonymize,
  emailVerified,
}: {
  customer: Customer;
  canExport: boolean;
  canAnonymize: boolean;
  emailVerified: boolean;
}) {
  const t = useTranslations('customers.data');
  const { busy, formError, run } = useApiForm();
  const [confirming, setConfirming] = useState(false);

  function download() {
    void run(async () => {
      const data = await api.get<unknown>(`/customers/${customer.id}/export`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customer-${customer.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  function anonymize() {
    void run(async () => {
      await api.post(`/customers/${customer.id}/anonymize`);
      window.location.reload();
    });
  }

  if (!canExport && !canAnonymize) return null;
  return (
    <Panel title={t('title')}>
      <p className="text-sm text-muted-foreground">{t('body')}</p>
      {!emailVerified && <Alert tone="warning" title={t('verifyFirst')} />}
      {formError && !confirming && <Alert tone="error" title={formError} />}
      <div className="flex flex-wrap gap-2">
        {canExport && (
          <Button variant="outline" onClick={download} disabled={busy || !emailVerified}>
            <Download aria-hidden className="size-4" />
            {t('export')}
          </Button>
        )}
        {canAnonymize && !customer.anonymized && (
          <Button
            variant="destructive"
            onClick={() => setConfirming(true)}
            disabled={busy || !emailVerified}
          >
            {t('anonymize')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title={t('confirmTitle', { name: customer.name })}
        body={
          <div className="space-y-2">
            <p>{t('confirmBody')}</p>
            {formError && <Alert tone="error" title={formError} />}
          </div>
        }
        confirmLabel={t('anonymize')}
        busy={busy}
        onConfirm={anonymize}
        onCancel={() => setConfirming(false)}
      />
    </Panel>
  );
}

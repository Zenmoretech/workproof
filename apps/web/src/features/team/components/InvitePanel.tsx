'use client';

import { MailPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { EMPLOYMENT_TYPES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useConfirmedList } from '@/lib/use-confirmed-list';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Branch } from '@/features/company/types';
import type { Invitation, Role } from '../types';
import { useRoleName } from './RoleName';

/** Settings → Users: invite by email and manage open invitations (spec §6.2). */
export function InvitePanel({
  roles,
  branches,
  invitations,
  canInvite,
  emailVerified,
}: {
  roles: Role[];
  branches: Branch[];
  invitations: Invitation[];
  canInvite: boolean;
  emailVerified: boolean;
}) {
  const t = useTranslations('team.invite');
  const tEmp = useTranslations('team.employment');
  const roleName = useRoleName();
  const format = useFormatter();
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Cancelled invitations disappear at once, without waiting for the page to refresh.
  // Shows confirmed invites and cancellations at once, whatever order page redraws arrive in.
  const list = useConfirmedList(invitations);
  const open = list.items;

  // Owners are invited only by owners; the API enforces it, the list just hides it.
  const offered = roles.filter((r) => r.key !== 'owner');

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const email = String(f.get('email') ?? '');
    setSentTo(null);
    void run(async () => {
      const created = await api.post<Invitation>('/users', {
        email,
        roleId: f.get('roleId'),
        branchId: (f.get('branchId') as string) || null,
        jobTitle: (f.get('jobTitle') as string) || undefined,
        employmentType: (f.get('employmentType') as string) || undefined,
      });
      setSentTo(email);
      list.upsert(created);
      form.reset();
      router.refresh();
    });
  }

  function act(id: string, action: 'resend' | 'revoke') {
    void run(async () => {
      if (action === 'revoke') {
        await api.post(`/invitations/${id}/revoke`);
        list.remove(id);
      } else {
        // Resend answers with the invitation's new expiry date.
        list.upsert(await api.post<Invitation>(`/invitations/${id}/resend`));
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {canInvite && (
        <Form
          onSubmit={onSubmit}
          disabled={!emailVerified}
          className="space-y-4 rounded-xl border bg-card shadow-card p-5"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <MailPlus aria-hidden className="size-4" />
            {t('title')}
          </h2>
          {!emailVerified && <Alert tone="warning" title={t('verifyFirst')} />}
          {formError && <Alert tone="error" title={formError} />}
          {sentTo && <Alert tone="success" title={t('sent', { email: sentTo })} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('email')} error={fieldErrors.email}>
              {(a) => (
                <Input
                  id={a.id}
                  name="email"
                  type="email"
                  autoComplete="off"
                  required
                  aria-invalid={a.invalid}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
            <Field label={t('role')} error={fieldErrors.roleId}>
              {(a) => (
                <Select id={a.id} name="roleId" required defaultValue="" aria-invalid={a.invalid}>
                  <option value="" disabled>
                    {t('chooseRole')}
                  </option>
                  {offered.map((r) => (
                    <option key={r.id} value={r.id}>
                      {roleName(r)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('branch')} error={fieldErrors.branchId}>
              {(a) => (
                <Select id={a.id} name="branchId" defaultValue="">
                  <option value="">{t('allBranches')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('jobTitle')}>{(a) => <Input id={a.id} name="jobTitle" />}</Field>
            <Field label={t('employmentType')}>
              {(a) => (
                <Select id={a.id} name="employmentType" defaultValue="">
                  <option value="">{t('notRecorded')}</option>
                  {EMPLOYMENT_TYPES.map((e) => (
                    <option key={e} value={e}>
                      {tEmp(e)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Button type="submit" disabled={busy} aria-busy={busy}>
            {t('send')}
          </Button>
        </Form>
      )}

      <section aria-labelledby="pending-heading" className="space-y-3">
        <h2 id="pending-heading" className="text-base font-semibold">
          {t('pending')}
        </h2>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('nonePending')}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card shadow-card">
            {open.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{i.email}</p>
                  <p className="text-sm text-muted-foreground">
                    {roleName(i.role)} ·{' '}
                    {i.status === 'EXPIRED'
                      ? t('expired')
                      : t('expires', {
                          date: format.dateTime(new Date(i.expiresAt), { dateStyle: 'medium' }),
                        })}
                  </p>
                </div>
                {canInvite && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !emailVerified}
                      onClick={() => act(i.id, 'resend')}
                    >
                      {t('resend')}
                      <span className="sr-only"> {i.email}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => act(i.id, 'revoke')}
                    >
                      {t('revoke')}
                      <span className="sr-only"> {i.email}</span>
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

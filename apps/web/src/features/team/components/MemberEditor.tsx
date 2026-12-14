'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { EMPLOYMENT_TYPES } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useApiForm } from '@/features/auth/use-api-form';
import type { Branch } from '@/features/company/types';
import type { Member, Role } from '../types';
import { useRoleName } from './RoleName';

interface Props {
  member: Member;
  roles: Role[];
  branches: Branch[];
  canAssignRole: boolean;
  isSelf: boolean;
}

/** Change a member's role, branch, details and state (spec §6.2). */
export function MemberEditor({ member, roles, branches, canAssignRole, isSelf }: Props) {
  const t = useTranslations('team.editor');
  const tEmp = useTranslations('team.employment');
  const roleName = useRoleName();
  const router = useRouter();
  const { busy, formError, fieldErrors, run } = useApiForm();
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<'SUSPENDED' | 'DEACTIVATED' | 'ACTIVE' | null>(null);
  const [reason, setReason] = useState('');

  const sensitive = 'phone' in member;
  // The person's state as the API last confirmed it (the page redraw may arrive later).
  const [status, setStatus] = useState(member.status);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => {
      const v = String(f.get(k) ?? '').trim();
      return v === '' ? null : v;
    };
    const next: Record<string, unknown> = {
      branchId: text('branchId'),
      jobTitle: text('jobTitle'),
      employmentType: text('employmentType'),
    };
    const skills = String(f.get('skills') ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (skills.join('|') !== (member.skills ?? []).join('|')) next.skills = skills;
    if (canAssignRole && !isSelf) next.roleId = f.get('roleId');
    if (sensitive) {
      next.phone = text('phone');
      next.employeeNumber = text('employeeNumber');
    }
    const current: Record<string, unknown> = {
      branchId: member.branch?.id ?? null,
      jobTitle: member.jobTitle,
      employmentType: member.employmentType,
      roleId: member.role.id,
      phone: member.phone ?? null,
      employeeNumber: member.employeeNumber ?? null,
    };
    const changes = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== current[k]));
    setSaved(false);
    if (Object.keys(changes).length === 0) return setSaved(true);
    void run(async () => {
      await api.patch(`/users/${member.id}`, changes);
      setSaved(true);
      router.refresh();
    });
  }

  function changeStatus() {
    if (!confirm) return;
    void run(async () => {
      const updated = await api.patch<Member>(`/users/${member.id}`, {
        status: confirm,
        ...(confirm !== 'ACTIVE' && reason.trim() ? { statusReason: reason.trim() } : {}),
      });
      setStatus(updated.status);
      setConfirm(null);
      setReason('');
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-5">
        <h2 className="text-base font-semibold">{t('details')}</h2>
        {formError && !confirm && <Alert tone="error" title={formError} />}
        {saved && <Alert tone="success" title={t('saved')} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('role')}
            hint={isSelf ? t('ownRole') : !canAssignRole ? t('noRoleAssign') : undefined}
            error={fieldErrors.roleId}
          >
            {(a) => (
              <Select
                id={a.id}
                name="roleId"
                defaultValue={member.role.id}
                disabled={!canAssignRole || isSelf}
                aria-describedby={a.describedBy}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {roleName(r)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('branch')} hint={t('branchHint')} error={fieldErrors.branchId}>
            {(a) => (
              <Select
                id={a.id}
                name="branchId"
                defaultValue={member.branch?.id ?? ''}
                aria-describedby={a.describedBy}
              >
                <option value="">{t('allBranches')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('jobTitle')} error={fieldErrors.jobTitle}>
            {(a) => <Input id={a.id} name="jobTitle" defaultValue={member.jobTitle ?? ''} />}
          </Field>
          <Field label={t('employmentType')} error={fieldErrors.employmentType}>
            {(a) => (
              <Select id={a.id} name="employmentType" defaultValue={member.employmentType ?? ''}>
                <option value="">{t('notRecorded')}</option>
                {EMPLOYMENT_TYPES.map((e) => (
                  <option key={e} value={e}>
                    {tEmp(e)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('skills')} hint={t('skillsHint')} error={fieldErrors.skills}>
              {(a) => (
                <Input
                  id={a.id}
                  name="skills"
                  defaultValue={(member.skills ?? []).join(', ')}
                  placeholder={t('skillsPlaceholder')}
                  aria-describedby={a.describedBy}
                />
              )}
            </Field>
          </div>
          {sensitive && (
            <>
              <Field label={t('phone')} hint={t('privateHint')} error={fieldErrors.phone}>
                {(a) => (
                  <Input
                    id={a.id}
                    name="phone"
                    type="tel"
                    autoComplete="off"
                    defaultValue={member.phone ?? ''}
                    aria-describedby={a.describedBy}
                  />
                )}
              </Field>
              <Field
                label={t('employeeNumber')}
                hint={t('privateHint')}
                error={fieldErrors.employeeNumber}
              >
                {(a) => (
                  <Input
                    id={a.id}
                    name="employeeNumber"
                    defaultValue={member.employeeNumber ?? ''}
                    aria-describedby={a.describedBy}
                  />
                )}
              </Field>
            </>
          )}
        </div>
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('save')}
        </Button>
      </Form>

      {!isSelf && (
        <section
          aria-labelledby="access-heading"
          className="space-y-3 rounded-xl border bg-card shadow-card p-5"
        >
          <h2 id="access-heading" className="text-base font-semibold">
            {t('access')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('accessBody')}</p>
          <div className="flex flex-wrap gap-2">
            {status !== 'ACTIVE' && (
              <Button variant="outline" onClick={() => setConfirm('ACTIVE')}>
                {t('reactivate')}
              </Button>
            )}
            {status === 'ACTIVE' && (
              <Button variant="outline" onClick={() => setConfirm('SUSPENDED')}>
                {t('suspend')}
              </Button>
            )}
            {status !== 'DEACTIVATED' && (
              <Button variant="destructive" onClick={() => setConfirm('DEACTIVATED')}>
                {t('deactivate')}
              </Button>
            )}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirm !== null}
        destructive={confirm !== 'ACTIVE'}
        busy={busy}
        title={confirm ? t(`confirm.${confirm}.title`, { name: member.name }) : ''}
        confirmLabel={confirm ? t(`confirm.${confirm}.button`) : ''}
        onCancel={() => setConfirm(null)}
        onConfirm={changeStatus}
        body={
          <div className="space-y-3">
            <p>{confirm ? t(`confirm.${confirm}.body`) : ''}</p>
            {formError && confirm && <Alert tone="error" title={formError} />}
            {confirm && confirm !== 'ACTIVE' && (
              <div className="space-y-1.5">
                <label htmlFor="status-reason" className="text-sm font-medium text-foreground">
                  {t('reason')}
                </label>
                <Input
                  id="status-reason"
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            )}
          </div>
        }
      />
    </div>
  );
}

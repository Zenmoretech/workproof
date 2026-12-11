'use client';

import { ChevronDown, Lock, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type FormEvent } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { api } from '@/lib/api-client';
import { useConfirmedList } from '@/lib/use-confirmed-list';
import { useApiForm } from '@/features/auth/use-api-form';
import type { PermissionInfo, Role } from '../types';
import { useRoleName } from './RoleName';

interface Props {
  roles: Role[];
  catalogue: PermissionInfo[];
  /** Permissions the viewer holds: only these can be given to a role. */
  mine: string[];
  canManage: boolean;
}

/** Settings → Roles: built-in bundles (read-only) and custom roles (spec §3, B3). */
export function RolesManager({ roles, catalogue, mine, canManage }: Props) {
  const t = useTranslations('roles');
  const roleName = useRoleName();
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useConfirmedList(roles);

  return (
    <div className="max-w-3xl space-y-4">
      {canManage &&
        (creating ? (
          <RoleForm
            catalogue={catalogue}
            mine={mine}
            onSaved={list.upsert}
            onDone={() => setCreating(false)}
          />
        ) : (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden className="size-4" />
            {t('create')}
          </Button>
        ))}

      <ul className="divide-y rounded-xl border bg-card shadow-card">
        {list.items.map((r) => {
          const expanded = open === r.id;
          return (
            <li key={r.id}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : r.id)}
                className="flex w-full items-center gap-3 p-4 text-left hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    {roleName(r)}
                    {r.isSystemRole && (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                        <Lock aria-hidden className="size-3" />
                        {t('builtIn')}
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t('summary', { permissions: r.permissions.length, members: r.memberCount })}
                  </p>
                </div>
                <ChevronDown
                  aria-hidden
                  className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
                />
              </button>
              {expanded &&
                (r.editable && canManage ? (
                  <div className="border-t p-4">
                    <RoleForm
                      catalogue={catalogue}
                      mine={mine}
                      role={r}
                      onSaved={list.upsert}
                      onDone={() => setOpen(null)}
                    />
                  </div>
                ) : (
                  <div className="border-t p-4">
                    <PermissionList catalogue={catalogue} selected={r.permissions} />
                  </div>
                ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useGroups(catalogue: PermissionInfo[]) {
  return useMemo(() => {
    const groups = new Map<string, PermissionInfo[]>();
    for (const p of catalogue) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
    return [...groups.entries()];
  }, [catalogue]);
}

function PermissionList({
  catalogue,
  selected,
}: {
  catalogue: PermissionInfo[];
  selected: string[];
}) {
  const t = useTranslations('roles');
  const tp = useTranslations('permissions');
  const groups = useGroups(catalogue);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {groups.map(([group, perms]) => {
        const held = perms.filter((p) => selected.includes(p.key));
        if (held.length === 0) return null;
        return (
          <div key={group}>
            <h3 className="text-sm font-semibold">{t(`groups.${group}`)}</h3>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
              {held.map((p) => (
                <li key={p.key}>{tp(p.key)}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function RoleForm({
  catalogue,
  mine,
  role,
  onSaved,
  onDone,
}: {
  catalogue: PermissionInfo[];
  mine: string[];
  role?: Role;
  onSaved: (role: Role) => void;
  onDone: () => void;
}) {
  const t = useTranslations('roles');
  const tp = useTranslations('permissions');
  const router = useRouter();
  const groups = useGroups(catalogue);
  const { busy, formError, fieldErrors, run } = useApiForm();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const permissions = f.getAll('permissions').map(String);
    void run(async () => {
      // Show the role exactly as the API saved it, whatever order page redraws arrive in.
      if (role) {
        onSaved(await api.put<Role>(`/roles/${role.id}/permissions`, { permissions }));
      } else {
        onSaved(
          await api.post<Role>('/roles', {
            name: f.get('name'),
            description: (f.get('description') as string) || undefined,
            permissions,
          }),
        );
      }
      onDone();
      router.refresh();
    });
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-4">
      {!role && <h2 className="text-base font-semibold">{t('create')}</h2>}
      {formError && <Alert tone="error" title={formError} />}
      {!role && (
        <div className="grid gap-4 sm:grid-cols-2">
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
          <Field label={t('description')}>{(a) => <Input id={a.id} name="description" />}</Field>
        </div>
      )}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">{t('permissionsLabel')}</legend>
        <p className="text-xs text-muted-foreground">{t('onlyYours')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map(([group, perms]) => (
            <fieldset key={group} className="rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">{t(`groups.${group}`)}</legend>
              {perms.map((p) => {
                const allowed = mine.includes(p.key);
                return (
                  <label
                    key={p.key}
                    className={`flex items-start gap-2 py-1 text-sm ${allowed ? '' : 'opacity-60'}`}
                  >
                    <input
                      type="checkbox"
                      name="permissions"
                      value={p.key}
                      defaultChecked={role?.permissions.includes(p.key)}
                      disabled={!allowed}
                      className="mt-0.5 size-4 accent-primary"
                    />
                    <span>{tp(p.key)}</span>
                  </label>
                );
              })}
            </fieldset>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {role ? t('savePermissions') : t('createButton')}
        </Button>
        <Button variant="outline" onClick={onDone} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

'use client';

import { Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/shared/EmptyState';
import { Input, Select } from '@/components/ui/field';
import { useHydrated } from '@/components/ui/form';
import type { Member } from '../types';
import { MemberStatusBadge } from './MemberStatusBadge';
import { RoleName } from './RoleName';

/** The team directory: search, filter by state, open a person. */
export function MemberList({ members }: { members: Member[] }) {
  const t = useTranslations('team');
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useHydrated();

  function setFilter(key: 'q' | 'status', value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`?${next.toString()}`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <form
          role="search"
          className="relative min-w-56 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', String(new FormData(e.currentTarget).get('q') ?? ''));
          }}
        >
          <label htmlFor="team-search" className="sr-only">
            {t('search')}
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id="team-search"
            name="q"
            type="search"
            defaultValue={params.get('q') ?? ''}
            placeholder={t('search')}
            className="pl-9"
          />
        </form>
        <label className="sr-only" htmlFor="team-status">
          {t('statusFilter')}
        </label>
        <Select
          id="team-status"
          className="w-auto"
          value={params.get('status') ?? ''}
          disabled={!hydrated}
          onChange={(e) => setFilter('status', e.target.value)}
        >
          <option value="">{t('allStates')}</option>
          <option value="ACTIVE">{t('stateActive')}</option>
          <option value="SUSPENDED">{t('stateSuspended')}</option>
          <option value="DEACTIVATED">{t('stateDeactivated')}</option>
        </Select>
      </div>

      {members.length === 0 ? (
        <EmptyState icon={Users} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {members.map((m) => (
            <li key={m.id}>
              <Link
                href={`/app/team/${m.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{m.name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {m.email}
                    {m.jobTitle ? ` · ${m.jobTitle}` : ''}
                  </p>
                  {m.skills?.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {m.skills.map((sk) => (
                        <span key={sk} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                          {sk}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
                <div className="text-sm">
                  <RoleName role={m.role} />
                  {m.branch && <span className="text-muted-foreground"> · {m.branch.name}</span>}
                </div>
                <MemberStatusBadge status={m.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

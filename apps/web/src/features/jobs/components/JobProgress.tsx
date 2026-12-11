'use client';

import { Check, ClipboardCheck, Hammer, ListTodo, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { JobStatus } from '@workproof/shared';
import { cn } from '@/lib/utils';
import { useJob } from '../store';
import type { Job } from '../types';

/**
 * Where the job is in its life (spec §7), as four plain phases: plan, do,
 * check, done. Live: it moves as soon as the job's status changes on this page.
 */
const PHASES = [
  { key: 'plan', icon: ListTodo, statuses: ['DRAFT', 'SCHEDULED', 'ASSIGNED'] },
  { key: 'do', icon: Hammer, statuses: ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'] },
  {
    key: 'check',
    icon: ClipboardCheck,
    statuses: ['SUBMITTED', 'AWAITING_APPROVAL', 'REWORK_REQUIRED'],
  },
  { key: 'done', icon: ShieldCheck, statuses: ['COMPLETED', 'ARCHIVED'] },
] as const;

/** Statuses that hold a job up: shown in amber at their step. */
const HELD: readonly JobStatus[] = ['ON_HOLD', 'REWORK_REQUIRED'];

export function JobProgress({ job: initial }: { job: Job }) {
  const job = useJob(initial);
  const t = useTranslations('jobs.progress');
  const tp = useTranslations('overview.phase');
  const ts = useTranslations('status.job');

  if (job.status === 'CANCELLED') {
    return (
      <p className="rounded-2xl border border-dashed bg-card/60 p-4 text-sm text-muted-foreground">
        {t('cancelled')}
      </p>
    );
  }
  const current = PHASES.findIndex((p) => (p.statuses as readonly string[]).includes(job.status));
  const held = HELD.includes(job.status);

  return (
    <ol
      aria-label={t('label')}
      className="grid grid-cols-4 gap-2 rounded-2xl border bg-card p-4 shadow-card sm:p-5"
    >
      {PHASES.map((p, i) => {
        const done = i < current || (i === current && p.key === 'done');
        const now = i === current && p.key !== 'done';
        return (
          <li
            key={p.key}
            aria-current={now ? 'step' : undefined}
            className="relative flex flex-col items-center text-center"
          >
            {/* The line to the next step: filled once this step is behind us. */}
            {i < PHASES.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  'absolute left-1/2 top-5 h-0.5 w-full',
                  i < current ? 'bg-success' : 'bg-border',
                )}
              />
            )}
            <span
              className={cn(
                'relative grid size-10 place-items-center rounded-full border-2 transition-colors',
                done && 'border-success bg-success text-white',
                now && !held && 'border-primary bg-primary text-primary-foreground shadow-brand',
                now && held && 'border-warning bg-warning text-white',
                !done && !now && 'border-border bg-card text-muted-foreground',
              )}
            >
              {done ? (
                <Check aria-hidden className="size-5" />
              ) : (
                <p.icon aria-hidden className="size-[18px]" />
              )}
            </span>
            <span
              className={cn('mt-2 text-sm font-semibold', !done && !now && 'text-muted-foreground')}
            >
              {tp(p.key)}
            </span>
            <span className="text-xs text-muted-foreground">
              {now ? ts(job.status) : done ? t('done') : t('todo')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

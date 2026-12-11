import { ArrowRightCircle, CircleDot, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import type { ActivityEvent } from '@/features/activity/types';
import { ActivityTimeline } from './ActivityTimeline';

export type RecordKind = 'job' | 'customer' | 'teamMember' | 'quote' | 'invoice' | 'project';

/**
 * Frame for every detail page (spec §5): status, owner, next action and the
 * activity timeline are always visible. Features fill the values and the body.
 */
export async function RecordDetail({
  kind,
  id,
  title,
  labels,
  status,
  owner,
  nextAction,
  events,
  fullLogHref,
  stacked = false,
  children,
}: {
  kind: RecordKind;
  id: string;
  /** Heading; defaults to the id (e.g. a job number). People show their name. */
  title?: string;
  /** Rename the second and third facts where "Owner" / "Next action" do not fit. */
  labels?: { owner?: string; nextAction?: string };
  status?: ReactNode;
  owner?: ReactNode;
  nextAction?: ReactNode;
  /** The record's activity timeline, newest first (F4). */
  events?: ActivityEvent[];
  /** Link to this record in the full activity log, for people allowed to open it. */
  fullLogHref?: string;
  /** One column always: for the phone-width staff app, even on a wide screen. */
  stacked?: boolean;
  children?: ReactNode;
}) {
  const t = await getTranslations('record');
  const notSet = <span className="text-muted-foreground">{t('notSet')}</span>;

  const facts = [
    { label: t('status'), value: status ?? notSet, icon: CircleDot, lead: false },
    { label: labels?.owner ?? t('owner'), value: owner ?? notSet, icon: UserRound, lead: false },
    {
      label: labels?.nextAction ?? t('nextAction'),
      value: nextAction ?? notSet,
      icon: ArrowRightCircle,
      lead: true,
    },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="inline-flex rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-accent-foreground">
          {t(`kind.${kind}`)}
        </p>
        <h1 className="mt-2 break-words text-[1.7rem] font-bold leading-tight tracking-tight sm:text-3xl">
          {title ?? id}
        </h1>
      </header>

      {/* Status, owner and the next step, side by side: what anyone opening the record needs first. */}
      <dl
        className={cn(
          'grid overflow-hidden rounded-2xl border bg-card shadow-card',
          !stacked && 'sm:grid-cols-3',
        )}
      >
        {facts.map((f) => (
          // A <dl> group may hold only <dt> and <dd>: the icon lives inside the <dt>.
          <div
            key={f.label}
            className={cn(
              'min-w-0 border-b p-4 last:border-b-0',
              !stacked && 'sm:border-b-0 sm:border-r sm:last:border-r-0',
              f.lead && 'bg-accent/50',
            )}
          >
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <f.icon
                aria-hidden
                className={cn('size-4 shrink-0', f.lead ? 'text-primary' : 'text-muted-foreground')}
              />
              {f.label}
            </dt>
            <dd className="mt-1.5 pl-6 text-sm font-semibold">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className={cn('grid gap-6', !stacked && 'lg:grid-cols-[1fr_22rem]')}>
        <div className="min-w-0">{children}</div>
        <ActivityTimeline events={events} fullLogHref={fullLogHref} />
      </div>
    </div>
  );
}

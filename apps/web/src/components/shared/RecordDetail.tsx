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
  children?: ReactNode;
}) {
  const t = await getTranslations('record');
  const notSet = <span className="text-muted-foreground">{t('notSet')}</span>;

  const facts = [
    { label: t('status'), value: status ?? notSet },
    { label: labels?.owner ?? t('owner'), value: owner ?? notSet },
    { label: labels?.nextAction ?? t('nextAction'), value: nextAction ?? notSet },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t(`kind.${kind}`)}
        </p>
        <h1 className="mt-1 break-all text-2xl font-semibold tracking-tight">{title ?? id}</h1>
      </header>

      <dl className="grid gap-3 sm:grid-cols-3">
        {facts.map((f) => (
          <div key={f.label} className="rounded-lg border p-4">
            <dt className="text-xs font-medium text-muted-foreground">{f.label}</dt>
            <dd className="mt-1 text-sm font-medium">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0">{children}</div>
        <ActivityTimeline events={events} fullLogHref={fullLogHref} />
      </div>
    </div>
  );
}

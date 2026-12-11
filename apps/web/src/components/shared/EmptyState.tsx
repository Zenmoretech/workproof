import { Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Empty state (spec §10): says what is missing and offers the next step. */
export function EmptyState({
  title,
  body,
  icon: Icon = Inbox,
  action,
  headingLevel = 2,
}: {
  title: string;
  body?: string;
  icon?: LucideIcon;
  action?: ReactNode;
  headingLevel?: 1 | 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div className="grid place-items-center rounded-2xl border border-dashed bg-card/60 px-6 py-14 text-center">
      <span
        aria-hidden
        className="grid size-14 place-items-center rounded-2xl bg-accent text-primary ring-8 ring-accent/40"
      >
        <Icon className="size-7" />
      </span>
      <Heading className="mt-5 text-lg font-semibold">{title}</Heading>
      {body && <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

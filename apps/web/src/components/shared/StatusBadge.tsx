import {
  Archive,
  Ban,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  Hourglass,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Send,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { JobStatus } from '@workproof/shared';
import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'info' | 'progress' | 'attention' | 'success' | 'danger';

const TONE_CLASS: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground ring-border',
  info: 'bg-accent text-accent-foreground ring-primary/15',
  progress: 'bg-primary/10 text-primary ring-primary/25',
  attention: 'bg-warning/10 text-[hsl(28_90%_26%)] ring-warning/30',
  success: 'bg-success/10 text-success ring-success/25',
  danger: 'bg-destructive/10 text-destructive ring-destructive/25',
};

/** Every status has its own icon AND its text label: colour is never the only signal. */
const JOB: Record<JobStatus, { icon: LucideIcon; tone: Tone }> = {
  DRAFT: { icon: CircleDashed, tone: 'neutral' },
  SCHEDULED: { icon: Clock, tone: 'info' },
  ASSIGNED: { icon: UserCheck, tone: 'info' },
  ACCEPTED: { icon: CircleDot, tone: 'info' },
  IN_PROGRESS: { icon: PlayCircle, tone: 'progress' },
  ON_HOLD: { icon: PauseCircle, tone: 'attention' },
  SUBMITTED: { icon: Send, tone: 'progress' },
  AWAITING_APPROVAL: { icon: Hourglass, tone: 'attention' },
  REWORK_REQUIRED: { icon: RotateCcw, tone: 'danger' },
  COMPLETED: { icon: CheckCircle2, tone: 'success' },
  CANCELLED: { icon: Ban, tone: 'neutral' },
  ARCHIVED: { icon: Archive, tone: 'neutral' },
};

/** Job status pill. Quote and invoice badges reuse the same pattern in F12. */
/** Works in server and client components alike. */
export function JobStatusBadge({ status }: { status: JobStatus }) {
  const t = useTranslations('status.job');
  const { icon: Icon, tone } = JOB[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset',
        TONE_CLASS[tone],
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {t(status)}
    </span>
  );
}

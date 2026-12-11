import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'info' | 'success' | 'warning' | 'error';

/** Each tone has its own icon AND a title, so meaning never rests on colour alone. */
const TONES: Record<Tone, { icon: LucideIcon; className: string }> = {
  info: { icon: Info, className: 'border-primary/30 bg-accent text-accent-foreground' },
  success: { icon: CheckCircle2, className: 'border-success/40 bg-success/10 text-foreground' },
  warning: { icon: AlertTriangle, className: 'border-warning/40 bg-warning/10 text-foreground' },
  error: { icon: XCircle, className: 'border-destructive/40 bg-destructive/10 text-foreground' },
};

/**
 * Success, warning, error and info messages (spec §10).
 * Errors and warnings are announced immediately (role=alert); others politely.
 */
export function Alert({
  tone,
  title,
  children,
  className,
}: {
  tone: Tone;
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  const { icon: Icon, className: toneClass } = TONES[tone];
  const urgent = tone === 'error' || tone === 'warning';
  return (
    <div
      role={urgent ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-xl border p-4 text-sm shadow-card', toneClass, className)}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-medium">{title}</p>
        {children && <div className="mt-1 text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}

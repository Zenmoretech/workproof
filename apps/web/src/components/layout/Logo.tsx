import Link from 'next/link';
import { cn } from '@/lib/utils';

/** The WorkProof mark and wordmark. `onDark` for the ink sidebar and brand panels. */
export function Logo({
  href = '/',
  onDark = false,
  compact = false,
}: {
  href?: string;
  onDark?: boolean;
  /** Mark only on small screens (the name stays for screen readers). */
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'flex items-center gap-2.5 text-[1.05rem] tracking-tight',
        onDark ? 'text-ink-foreground' : 'text-foreground',
      )}
    >
      <img
        src="/icons/icon.svg"
        alt=""
        width={30}
        height={30}
        className={cn('rounded-lg', onDark ? 'ring-1 ring-white/15' : 'shadow-brand')}
      />
      <span className={compact ? 'sr-only sm:not-sr-only' : undefined}>
        <span className="font-medium">Work</span>
        <span className="font-extrabold">Proof</span>
      </span>
    </Link>
  );
}

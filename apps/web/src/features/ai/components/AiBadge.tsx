import { Sparkles } from 'lucide-react';

/** The label every AI-made draft carries (spec §16: "Label AI-generated content"). */
export function AiBadge({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs font-semibold uppercase">
      <Sparkles aria-hidden className="size-3.5" />
      {children}
    </p>
  );
}

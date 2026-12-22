'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';

/**
 * Fades and lifts its content in when it scrolls into view. Content already on
 * screen, content seen without JavaScript and visitors who ask for reduced motion
 * get it shown straight away, so nothing can stay hidden.
 */
export function Reveal({
  children,
  as = 'div',
  delay = 0,
  className,
}: {
  children: ReactNode;
  as?: 'div' | 'li';
  /** Milliseconds, to stagger items in a row. */
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<'shown' | 'pending' | 'revealed'>('shown');

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setState('pending');
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState('revealed');
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const Tag = as as 'div';
  const style: CSSProperties | undefined =
    delay && state !== 'shown' ? { transitionDelay: `${delay}ms` } : undefined;
  return (
    <Tag
      ref={ref as Ref<HTMLDivElement>}
      className={cn(
        className,
        state === 'pending' && 'reveal-pending',
        state === 'revealed' && 'reveal-shown',
      )}
      style={style}
    >
      {children}
    </Tag>
  );
}

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The home page header: see-through over the dark banner, then a solid bar once
 * the visitor scrolls, so the links stay readable over the light sections.
 */
export function StickyHeader({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 24);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-30 text-ink-foreground transition-[background-color,box-shadow] duration-200',
        scrolled ? 'bg-ink/95 shadow-lg backdrop-blur' : 'bg-transparent',
      )}
    >
      {children}
    </header>
  );
}

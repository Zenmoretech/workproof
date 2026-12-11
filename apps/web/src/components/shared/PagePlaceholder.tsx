'use client';

import { Construction } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

/**
 * Stand-in for pages whose feature is not built yet. Delete when the real page lands.
 * Pass `nested` when the page already has its own h1 (e.g. inside RecordDetail).
 */
export function PagePlaceholder({ nested = false }: { nested?: boolean }) {
  const pathname = usePathname();
  const t = useTranslations('common');
  const Heading = nested ? 'h2' : 'h1';

  return (
    <div className="grid place-items-center rounded-xl border bg-card/60 border-dashed px-6 py-16 text-center">
      <Construction aria-hidden className="size-8 text-muted-foreground" />
      <Heading className="mt-3 text-lg font-semibold">{t('comingSoon')}</Heading>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('comingSoonBody')}</p>
      <code className="mt-4 rounded bg-muted px-2 py-1 text-xs text-muted-foreground">
        {pathname}
      </code>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { AccessContext } from '@workproof/shared';
import { cn } from '@/lib/utils';
import { SURFACES, filterNav, isActive, isGroup, type NavItem, type Surface } from './nav-config';

/** The ink sidebar: the current page carries a bright marker as well as aria-current. */
export function SideNav({ surface, access }: { surface: Surface; access: AccessContext }) {
  const entries = filterNav(SURFACES[surface].side ?? [], access);
  const pathname = usePathname();
  const t = useTranslations('nav');
  const tc = useTranslations('common');

  const link = (item: NavItem, nested = false) => {
    const active = isActive(pathname, item);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-ink-muted transition-colors hover:bg-ink-raised hover:text-ink-foreground',
          nested && 'pl-10',
          active && 'bg-ink-raised text-ink-foreground',
        )}
      >
        {active && (
          <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-ink-accent" />
        )}
        {Icon && !nested && (
          <Icon
            aria-hidden
            className={cn(
              'size-[18px] shrink-0 transition-colors',
              active ? 'text-ink-accent' : 'text-ink-muted group-hover:text-ink-foreground',
            )}
          />
        )}
        {nested && (
          <span
            aria-hidden
            className={cn(
              'absolute left-[1.15rem] size-1.5 rounded-full',
              active ? 'bg-ink-accent' : 'bg-ink-muted/50',
            )}
          />
        )}
        {t(item.labelKey)}
      </Link>
    );
  };

  return (
    <nav aria-label={tc('mainNav')} className="flex flex-col gap-0.5 px-3 py-4">
      {entries.map((entry) => {
        if (!isGroup(entry)) return link(entry);
        const Icon = entry.icon;
        const headingId = `nav-group-${entry.labelKey}`;
        return (
          <div
            key={entry.labelKey}
            role="group"
            aria-labelledby={headingId}
            className="mt-2 flex flex-col gap-0.5"
          >
            <span
              id={headingId}
              className="flex h-9 items-center gap-3 px-3 text-sm font-medium text-ink-muted"
            >
              {Icon && <Icon aria-hidden className="size-[18px] shrink-0" />}
              {t(entry.labelKey)}
            </span>
            {entry.children.map((child) => link(child, true))}
          </div>
        );
      })}
    </nav>
  );
}

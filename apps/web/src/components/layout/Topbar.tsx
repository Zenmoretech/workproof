import { Bell, Plus } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { canAccess, type AccessContext } from '@workproof/shared';
import { AccountMenu } from '@/features/auth/components/AccountMenu';
import { serverGet } from '@/lib/server-api';
import { getMe } from '@/lib/session';
import { GlobalSearch } from './GlobalSearch';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { SURFACES, type Surface } from './nav-config';

export async function Topbar({ surface, access }: { surface: Surface; access: AccessContext }) {
  const t = await getTranslations('common');
  const { home, search, side } = SURFACES[surface];
  const me = await getMe();
  // Create-job stays one tap away from every company page (spec §5 navigation rules).
  const canCreateJob = surface === 'company' && canAccess({ permission: 'job.create' }, access);
  // F9: the bell shows unread in-app notifications.
  const notificationsHref =
    surface === 'company'
      ? '/app/notifications'
      : surface === 'staff'
        ? '/staff/notifications'
        : null;
  const unread =
    me && notificationsHref
      ? ((await serverGet<{ count: number }>('/notifications/unread-count'))?.count ?? 0)
      : 0;

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-card/85 px-4 backdrop-blur-md md:px-8 print:hidden">
      {/* The sidebar shows the logo on wide screens; without one, the top bar does. */}
      <div className={side ? 'md:hidden' : undefined}>
        <Logo href={home} compact />
      </div>
      {search && <GlobalSearch action={search} />}
      <div className="ml-auto flex items-center gap-1">
        {canCreateJob && (
          <Link
            href="/app/jobs/new"
            className="inline-flex h-touch items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-shadow hover:bg-primary/90 hover:shadow-brand"
          >
            <Plus aria-hidden className="size-4" />
            <span className="hidden sm:inline">{t('newJob')}</span>
            <span className="sr-only sm:hidden">{t('newJob')}</span>
          </Link>
        )}
        <LanguageSwitcher />
        {me && notificationsHref && (
          <Link
            href={notificationsHref}
            aria-label={
              unread > 0 ? t('notificationsUnread', { count: unread }) : t('notifications')
            }
            className="relative grid size-touch place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Bell aria-hidden className="size-5" />
            {unread > 0 && (
              <span
                aria-hidden
                className="absolute right-1 top-1 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-semibold leading-4 text-destructive-foreground"
              >
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </Link>
        )}
        {me && (
          <AccountMenu
            name={me.user.name}
            email={me.user.email}
            company={me.activeTenant?.name ?? me.portal?.companyName ?? ''}
          />
        )}
      </div>
    </header>
  );
}

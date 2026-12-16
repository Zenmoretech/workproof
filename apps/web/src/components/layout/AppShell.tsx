import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { TermsUpdateBanner } from '@/features/auth/components/TermsUpdateBanner';
import { VerifyEmailBanner } from '@/features/auth/components/VerifyEmailBanner';
import { ClosureBanner } from '@/features/company/components/ClosureBanner';
import { getMe } from '@/lib/session';
import { getViewerAccess } from '@/lib/viewer';
import { BottomNav } from './BottomNav';
import { Logo } from './Logo';
import { SURFACES, type Surface } from './nav-config';
import { SideNav } from './SideNav';
import { Topbar } from './Topbar';

/**
 * Shared shell: left sidebar on desktop, bottom tabs on mobile (spec §5).
 * Surfaces without a sidebar (staff PWA) use bottom tabs on every screen size.
 * Navigation shows only what the viewer's plan and permissions allow.
 */
/** Up to two letters from a company name, for its badge. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export async function AppShell({ surface, children }: { surface: Surface; children: ReactNode }) {
  const t = await getTranslations('common');
  const { side, home } = SURFACES[surface];
  const access = await getViewerAccess(surface);
  const me = await getMe();

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        {t('skipToContent')}
      </a>

      {side && (
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto bg-ink text-ink-foreground print:hidden md:flex">
          <div className="flex h-16 items-center px-5">
            <Logo href={home} onDark />
          </div>
          <div className="flex-1">
            <SideNav surface={surface} access={access} />
          </div>
          {(me?.activeTenant ?? me?.portal) && (
            // Which company this is, always in view: people can belong to several.
            <div className="m-3 flex items-center gap-3 rounded-xl bg-ink-raised p-3">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink-accent/15 text-sm font-bold text-ink-accent"
              >
                {initials(me.activeTenant?.name ?? me.portal!.companyName)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {me.activeTenant?.name ?? me.portal!.companyName}
                </span>
                <span className="block truncate text-xs text-ink-muted">
                  {me.portal && !me.activeTenant
                    ? `${me.user.name} · ${me.portal.customerName}`
                    : me.user.name}
                </span>
              </span>
            </div>
          )}
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar surface={surface} access={access} />
        {me && !me.user.emailVerified && <VerifyEmailBanner email={me.user.email} />}
        {me?.legal?.needsAcceptance && <TermsUpdateBanner />}
        {me?.activeTenant?.closesAt && (
          <ClosureBanner
            closesAt={me.activeTenant.closesAt}
            timeZone={me.activeTenant.timezone}
            isOwner={me.membership?.role.key === 'owner'}
          />
        )}
        {/* Room at the bottom for the tab bar, wherever it shows (always, when there is no sidebar). */}
        <main
          id="main"
          className={cn('flex-1 px-4 py-6 pb-28 md:px-10 md:py-8', side ? 'md:pb-10' : 'md:pb-28')}
        >
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>

      <BottomNav
        surface={surface}
        access={access}
        className={side ? 'md:hidden print:hidden' : 'print:hidden'}
      />
    </div>
  );
}

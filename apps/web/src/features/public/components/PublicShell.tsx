import Link from 'next/link';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';

/**
 * Header and footer for the public pages anyone can open without signing in
 * (help, status). The landing page has its own, larger header.
 */
export async function PublicShell({ children }: { children: ReactNode }) {
  const t = await getTranslations('publicPages');
  const tc = await getTranslations('common');
  const tl = await getTranslations('legal');
  const links = [
    { href: '/help', label: t('help') },
    { href: '/status', label: t('status') },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-foreground"
      >
        {tc('skipToContent')}
      </a>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Logo href="/" compact />
          <nav aria-label={t('navLabel')}>
            <ul className="flex items-center gap-1 text-sm font-medium">
              {links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="inline-flex min-h-touch items-center rounded-lg px-3 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitcher />
            <Link
              href="/login"
              className="inline-flex h-touch items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {t('signIn')}
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6">
        {children}
      </main>

      <footer className="border-t bg-card">
        <ul className="mx-auto flex max-w-4xl flex-wrap gap-x-5 gap-y-2 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <li>
            <Link href="/" className="hover:text-foreground hover:underline">
              {t('home')}
            </Link>
          </li>
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="hover:text-foreground hover:underline">
                {l.label}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/legal/terms" className="hover:text-foreground hover:underline">
              {tl('termsTitle')}
            </Link>
          </li>
          <li>
            <Link href="/legal/privacy" className="hover:text-foreground hover:underline">
              {tl('privacyTitle')}
            </Link>
          </li>
        </ul>
      </footer>
    </div>
  );
}

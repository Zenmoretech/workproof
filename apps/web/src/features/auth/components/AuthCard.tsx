import { ArrowRight, Camera, CalendarRange, ShieldCheck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';

/**
 * Shared frame for sign-in, sign-up, password and invitation pages: the brand
 * promise on the left (large screens), the form on the right.
 */
export async function AuthCard({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const tc = await getTranslations('common');
  const tb = await getTranslations('auth.brand');
  const th = await getTranslations('home');
  const tp = await getTranslations('publicPages');
  const points = [
    { icon: CalendarRange, title: tb('plan'), body: tb('planBody') },
    { icon: Camera, title: tb('proof'), body: tb('proofBody') },
    { icon: Wallet, title: tb('paid'), body: tb('paidBody') },
  ];

  return (
    <div className="flex min-h-dvh">
      <aside className="relative hidden w-[44%] max-w-2xl flex-col justify-between overflow-hidden bg-ink p-12 text-ink-foreground lg:flex">
        {/* Soft brand light in the corner; decoration only. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 size-[28rem] rounded-full bg-primary/40 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-24 size-[24rem] rounded-full bg-ink-accent/15 blur-3xl"
        />
        <div className="relative">
          <Logo href="/" onDark />
        </div>
        <div className="relative space-y-10">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ink-accent">
              <ShieldCheck aria-hidden className="size-4" />
              {tb('eyebrow')}
            </p>
            <p className="mt-5 text-4xl font-bold leading-[1.1] tracking-tight xl:text-5xl">
              {tc('tagline')}
            </p>
            <p className="mt-4 max-w-md text-base text-ink-muted">{tb('lead')}</p>
          </div>
          <ul className="space-y-5">
            {points.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 text-ink-accent ring-1 ring-white/10">
                  <p.icon aria-hidden className="size-5" />
                </span>
                <div>
                  <p className="font-semibold">{p.title}</p>
                  <p className="text-sm text-ink-muted">{p.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-ink-muted">{tb('footnote')}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-accent hover:underline"
          >
            {th('whatIs')}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      </aside>

      <main className="flex flex-1 flex-col bg-background">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <div className="lg:hidden">
            <Logo href="/" />
          </div>
          <div className="ml-auto flex items-center gap-4">
            <Link href="/help" className="text-sm font-medium text-primary hover:underline">
              {tp('help')}
            </Link>
            <LanguageSwitcher />
          </div>
        </div>
        <div className="flex flex-1 items-start justify-center px-4 pb-16 pt-4 sm:items-center sm:pt-0">
          <div className={wide ? 'w-full max-w-xl' : 'w-full max-w-md'}>
            <p className="mb-6 text-center text-sm font-medium text-muted-foreground lg:hidden">
              {tc('tagline')}
            </p>
            <div className="rounded-2xl border bg-card p-6 shadow-lift sm:p-8">
              <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
              {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
              {children}
            </div>
            {footer && (
              <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>
            )}
            <p className="mt-4 text-center text-sm lg:hidden">
              <Link href="/" className="font-medium text-primary hover:underline">
                {th('whatIs')}
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

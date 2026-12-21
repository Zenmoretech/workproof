import {
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarRange,
  Camera,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileText,
  Fingerprint,
  HardHat,
  Languages,
  ListChecks,
  Lock,
  MapPin,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { getMe, homeFor } from '@/lib/session';
import { cn } from '@/lib/utils';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('home');
  return {
    title: { absolute: t('metaTitle') },
    description: t('metaDescription'),
    alternates: { canonical: '/' },
    openGraph: {
      type: 'website',
      siteName: 'WorkProof',
      url: '/',
      title: t('metaTitle'),
      description: t('metaDescription'),
    },
    twitter: { title: t('metaTitle'), description: t('metaDescription') },
  };
}

const linkButton =
  'inline-flex h-touch items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition-[color,background-color,border-color,box-shadow] duration-150';
const primaryButton = cn(
  linkButton,
  'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:shadow-brand',
);

const FAQ = [
  'install',
  'offline',
  'visibility',
  'approval',
  'languages',
  'data',
  'export',
] as const;

const INDUSTRIES = [
  'cleaning',
  'maintenance',
  'construction',
  'facilities',
  'landscaping',
  'pest_control',
] as const;

/**
 * Public home page: what WorkProof is, who it is for and how to start. Signed-in
 * users go straight to their own start page. Visitors without a session cookie
 * never wait for the API, so the page stays fast while the API is waking up.
 */
export default async function Home() {
  if ((await cookies()).has('wp_session')) {
    const me = await getMe().catch(() => null);
    if (me?.activeTenant || me?.portal) redirect(homeFor(me));
  }

  const t = await getTranslations('home');
  // Tamil words run much wider, so its headline is one size smaller.
  const tamil = (await getLocale()) === 'ta';
  const tc = await getTranslations('common');
  const tb = await getTranslations('auth.brand');
  const tcat = await getTranslations('categories');
  const tl = await getTranslations('legal');

  const steps = [
    { icon: CalendarRange, title: tb('plan'), body: tb('planBody') },
    { icon: Camera, title: tb('proof'), body: tb('proofBody') },
    { icon: Wallet, title: tb('paid'), body: tb('paidBody') },
  ];
  const features = [
    { icon: ListChecks, key: 'jobs' },
    { icon: Smartphone, key: 'staff' },
    { icon: Fingerprint, key: 'proof' },
    { icon: ClipboardCheck, key: 'approval' },
    { icon: FileText, key: 'finance' },
    { icon: BarChart3, key: 'reports' },
  ] as const;
  const people = [
    { icon: Building2, key: 'office' },
    { icon: HardHat, key: 'staff' },
    { icon: UserCheck, key: 'customers' },
  ] as const;
  const trust = [
    { icon: Lock, key: 'separate' },
    { icon: Users, key: 'roles' },
    { icon: ShieldCheck, key: 'audit' },
    { icon: Languages, key: 'languages' },
  ] as const;

  return (
    <div className="relative flex min-h-dvh flex-col bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2"
      >
        {tc('skipToContent')}
      </a>

      {/* Sits on top of the dark hero, so the soft light runs behind both. */}
      <header className="absolute inset-x-0 top-0 z-10 text-ink-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
          <Logo href="/" onDark compact />
          <nav aria-label={t('navLabel')} className="ml-6 hidden md:block">
            <ul className="flex items-center gap-1 text-sm font-medium">
              {[
                { href: '#how', label: t('navHow') },
                { href: '#features', label: t('navFeatures') },
                { href: '#faq', label: t('navFaq') },
              ].map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className="rounded-lg px-3 py-2 text-ink-muted transition-colors hover:bg-white/10 hover:text-ink-foreground"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <div className="text-foreground">
              <LanguageSwitcher />
            </div>
            <Link
              href="/login"
              className={cn(linkButton, 'px-3 text-ink-foreground hover:bg-white/10')}
            >
              {t('signIn')}
            </Link>
            <Link href="/register" className={cn(primaryButton, 'hidden px-4 sm:inline-flex')}>
              {t('getStarted')}
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden bg-ink text-ink-foreground">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-40 -top-40 size-[32rem] rounded-full bg-primary/40 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-48 -left-32 size-[28rem] rounded-full bg-ink-accent/15 blur-3xl"
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pb-20 pt-28 sm:px-6 sm:pb-28 sm:pt-36 lg:grid-cols-[1.15fr_0.85fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ink-accent">
                <ShieldCheck aria-hidden className="size-4" />
                {tb('eyebrow')}
              </p>
              <h1
                className={cn(
                  'mt-6 max-w-3xl font-bold tracking-tight',
                  tamil
                    ? 'text-3xl leading-[1.3] sm:text-4xl lg:text-5xl'
                    : 'text-4xl leading-[1.1] sm:text-5xl lg:text-6xl',
                )}
              >
                {tc('tagline')}
              </h1>
              <p className="mt-6 max-w-2xl text-lg text-ink-muted">{t('heroLead')}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/register" className={primaryButton}>
                  {t('heroPrimary')}
                </Link>
                <Link
                  href="/login"
                  className={cn(
                    linkButton,
                    'border border-white/25 text-ink-foreground hover:border-white/50 hover:bg-white/10',
                  )}
                >
                  {t('heroSecondary')}
                </Link>
              </div>
              <p className="mt-6 text-sm text-ink-muted">{t('heroNote')}</p>
            </div>
            <JobPreview t={t} />
          </div>
        </section>

        {/* Who it is for */}
        <section aria-labelledby="industries" className="border-b bg-card">
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
            <h2 id="industries" className="text-center text-sm font-semibold text-muted-foreground">
              {t('industriesTitle')}
            </h2>
            <ul className="mt-5 flex flex-wrap justify-center gap-2">
              {INDUSTRIES.map((key) => (
                <li
                  key={key}
                  className="rounded-full border bg-background px-4 py-1.5 text-sm font-medium"
                >
                  {tcat(key)}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <h2 id="how" className="text-3xl font-bold tracking-tight">
            {t('howTitle')}
          </h2>
          <p className="mt-2 text-muted-foreground">{t('howLead')}</p>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-2xl border bg-card p-6 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                    <s.icon aria-hidden className="size-5" />
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('step', { n: i + 1 })}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Features */}
        <section aria-labelledby="features" className="border-y bg-card">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <h2 id="features" className="text-3xl font-bold tracking-tight">
              {t('featuresTitle')}
            </h2>
            <p className="mt-2 text-muted-foreground">{t('featuresLead')}</p>
            <ul className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <li key={f.key} className="flex gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <f.icon aria-hidden className="size-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold">{t(`features.${f.key}Title`)}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t(`features.${f.key}Body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* People */}
        <section aria-labelledby="people" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <h2 id="people" className="text-3xl font-bold tracking-tight">
            {t('peopleTitle')}
          </h2>
          <ul className="mt-10 grid gap-6 md:grid-cols-3">
            {people.map((p) => (
              <li key={p.key} className="rounded-2xl border bg-card p-6 shadow-card">
                <p.icon aria-hidden className="size-6 text-primary" />
                <h3 className="mt-4 text-lg font-semibold">{t(`people.${p.key}Title`)}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{t(`people.${p.key}Body`)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Trust */}
        <section aria-labelledby="trust" className="bg-ink text-ink-foreground">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <h2 id="trust" className="text-3xl font-bold tracking-tight">
              {t('trustTitle')}
            </h2>
            <ul className="mt-8 grid gap-5 sm:grid-cols-2">
              {trust.map((item) => (
                <li key={item.key} className="flex gap-3">
                  <item.icon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-accent" />
                  <p className="text-ink-muted">{t(`trust.${item.key}`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Questions */}
        <section aria-labelledby="faq" className="border-b bg-card">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 id="faq" className="text-3xl font-bold tracking-tight">
                {t('faqTitle')}
              </h2>
              <p className="mt-2 text-muted-foreground">{t('faqLead')}</p>
            </div>
            <div className="divide-y rounded-2xl border bg-background">
              {FAQ.map((key) => (
                <details
                  key={key}
                  className="group px-5 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold">
                    {t(`faq.${key}Q`)}
                    <ChevronDown
                      aria-hidden
                      className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                    />
                  </summary>
                  <p className="pb-5 text-sm text-muted-foreground">{t(`faq.${key}A`)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section aria-labelledby="cta" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="rounded-3xl border bg-card p-8 text-center shadow-lift sm:p-12">
            <CheckCircle2 aria-hidden className="mx-auto size-10 text-primary" />
            <h2 id="cta" className="mt-4 text-3xl font-bold tracking-tight">
              {t('ctaTitle')}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-muted-foreground">{t('ctaBody')}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/register" className={primaryButton}>
                {t('heroPrimary')}
              </Link>
              <Link
                href="/login"
                className={cn(
                  linkButton,
                  'border border-input bg-card shadow-card hover:border-primary/40 hover:bg-accent/60',
                )}
              >
                {t('heroSecondary')}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <p>{t('footerRights', { year: new Date().getFullYear() })}</p>
          <nav aria-label={t('footerNav')} className="ml-auto flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/legal/terms" className="hover:text-foreground hover:underline">
              {tl('termsTitle')}
            </Link>
            <Link href="/legal/privacy" className="hover:text-foreground hover:underline">
              {tl('privacyTitle')}
            </Link>
            <a href="#faq" className="hover:text-foreground hover:underline">
              {t('navFaq')}
            </a>
            <Link href="/login" className="hover:text-foreground hover:underline">
              {t('signIn')}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/**
 * An example job card in the hero, to show at a glance what WorkProof keeps for
 * each job. Decoration only: screen readers get the same story from the text.
 */
function JobPreview({ t }: { t: Awaited<ReturnType<typeof getTranslations<'home'>>> }) {
  const tasks = [t('preview.task1'), t('preview.task2'), t('preview.task3')];
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-md select-none lg:mx-0 lg:ml-auto">
      <div className="rounded-2xl bg-card p-5 text-foreground shadow-lift ring-1 ring-white/10 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <p className="text-lg font-semibold leading-tight">{t('preview.job')}</p>
          <span className="shrink-0 rounded-full bg-warning/10 px-2.5 py-1 text-xs font-semibold text-[hsl(28_90%_26%)] ring-1 ring-warning/30">
            {t('preview.status')}
          </span>
        </div>
        <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
          <p className="flex items-center gap-2">
            <MapPin className="size-4 shrink-0" />
            {t('preview.site')}
          </p>
          <p className="flex items-center gap-2">
            <Clock className="size-4 shrink-0" />
            {t('preview.time')}
          </p>
        </div>
        <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t('preview.checklist')}
        </p>
        <ul className="mt-2 space-y-2 text-sm">
          {tasks.map((task) => (
            <li key={task} className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-success" />
              {task}
            </li>
          ))}
        </ul>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {[
            'from-sky-200 to-cyan-100',
            'from-slate-200 to-sky-100',
            'from-teal-100 to-sky-200',
          ].map((tone) => (
            <div
              key={tone}
              className={cn(
                'grid aspect-[4/3] place-items-center rounded-lg bg-gradient-to-br',
                tone,
              )}
            >
              <Camera className="size-5 text-slate-500" />
            </div>
          ))}
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Fingerprint className="size-4 shrink-0 text-primary" />
          {t('preview.photos')}
        </p>
      </div>
      <div className="absolute -bottom-5 left-4 flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm font-semibold text-success shadow-lift ring-1 ring-black/5 sm:-left-6">
        <BadgeCheck className="size-5" />
        {t('preview.approved')}
      </div>
    </div>
  );
}

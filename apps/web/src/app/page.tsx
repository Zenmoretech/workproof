import {
  ArrowRight,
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
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { Reveal } from '@/features/home/components/Reveal';
import { StickyHeader } from '@/features/home/components/StickyHeader';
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

type HomeT = Awaited<ReturnType<typeof getTranslations<'home'>>>;

const linkButton =
  'inline-flex h-touch items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150';
const primaryButton = cn(
  linkButton,
  'bg-primary text-primary-foreground shadow-sm hover:-translate-y-px hover:bg-primary/90 hover:shadow-brand',
);
const ghostOnDark = cn(
  linkButton,
  'border border-white/25 text-ink-foreground hover:border-white/50 hover:bg-white/10',
);
const sectionTitle = 'scroll-mt-24 text-3xl font-bold tracking-tight sm:text-4xl';
const eyebrow = 'text-sm font-semibold uppercase tracking-wider text-primary';

const FAQ = [
  'install',
  'offline',
  'visibility',
  'approval',
  'languages',
  'data',
  'export',
] as const;
const COMPARE = ['photos', 'dispute', 'checklist', 'money'] as const;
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
  const tp = await getTranslations('publicPages');

  const navLinks = [
    { href: '#how', label: t('navHow') },
    { href: '#features', label: t('navFeatures') },
    { href: '#faq', label: t('navFaq') },
  ];
  const heroPoints = [
    { icon: Smartphone, label: t('heroPoints.install') },
    { icon: WifiOff, label: t('heroPoints.offline') },
    { icon: Languages, label: t('heroPoints.languages') },
  ];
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
    { icon: Building2, key: 'office', mock: <OfficeMock t={t} /> },
    { icon: HardHat, key: 'staff', mock: <StaffMock t={t} /> },
    { icon: UserCheck, key: 'customers', mock: <CustomerMock t={t} /> },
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
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-foreground"
      >
        {tc('skipToContent')}
      </a>

      <StickyHeader>
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <Logo href="/" onDark compact />
          <nav aria-label={t('navLabel')} className="ml-6 hidden md:block">
            <ul className="flex items-center gap-1 text-sm font-medium">
              {navLinks.map((l) => (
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
      </StickyHeader>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden bg-ink text-ink-foreground">
          <div
            aria-hidden
            className="pointer-events-none anim-drift absolute -right-40 -top-40 size-[34rem] rounded-full bg-primary/40 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none anim-drift-slow absolute -bottom-48 -left-32 size-[28rem] rounded-full bg-ink-accent/15 blur-3xl"
          />
          {/* A faint grid, like ledger paper. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-16 px-4 pb-24 pt-28 sm:px-6 sm:pb-32 sm:pt-36 lg:grid-cols-[1.15fr_0.85fr]">
            <div>
              <p className="anim-fade-up inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ink-accent ring-1 ring-white/10">
                <ShieldCheck aria-hidden className="size-4" />
                {tb('eyebrow')}
              </p>
              <h1
                className={cn(
                  'anim-fade-up mt-6 max-w-3xl font-bold tracking-tight [animation-delay:120ms]',
                  tamil
                    ? 'text-3xl leading-[1.3] sm:text-4xl lg:text-5xl'
                    : 'text-4xl leading-[1.08] sm:text-5xl lg:text-6xl',
                )}
              >
                {tc('tagline')}
              </h1>
              <p className="anim-fade-up mt-6 max-w-2xl text-lg text-ink-muted [animation-delay:240ms]">
                {t('heroLead')}
              </p>
              <div className="anim-fade-up mt-8 flex flex-wrap gap-3 [animation-delay:360ms]">
                <Link href="/register" className={primaryButton}>
                  {t('heroPrimary')}
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
                <Link href="/login" className={ghostOnDark}>
                  {t('heroSecondary')}
                </Link>
              </div>
              <ul className="anim-fade-up mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-ink-muted [animation-delay:480ms]">
                {heroPoints.map((p) => (
                  <li key={p.label} className="flex items-center gap-2">
                    <p.icon aria-hidden className="size-4 text-ink-accent" />
                    {p.label}
                  </li>
                ))}
              </ul>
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
            <div className="mt-5 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] motion-reduce:[mask-image:none]">
              <div className="anim-marquee flex w-max motion-reduce:w-auto motion-reduce:justify-center">
                {[0, 1, 2, 3].map((copy) => (
                  <ul
                    key={copy}
                    aria-hidden={copy > 0 || undefined}
                    className={cn(
                      'flex shrink-0 gap-2 pr-2',
                      copy === 0
                        ? 'motion-reduce:flex-wrap motion-reduce:justify-center motion-reduce:pr-0'
                        : 'motion-reduce:hidden',
                    )}
                  >
                    {INDUSTRIES.map((key) => (
                      <li
                        key={key}
                        className="whitespace-nowrap rounded-full border bg-background px-4 py-1.5 text-sm font-medium"
                      >
                        {tcat(key)}
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Without and with WorkProof */}
        <section aria-labelledby="why" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
          <Reveal className="max-w-2xl">
            <p className={eyebrow}>{t('compareEyebrow')}</p>
            <h2 id="why" className={cn(sectionTitle, 'mt-2')}>
              {t('compareTitle')}
            </h2>
            <p className="mt-3 text-muted-foreground">{t('compareLead')}</p>
          </Reveal>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <Reveal className="rounded-2xl border bg-card p-6 sm:p-8">
              <h3 className="flex items-center gap-2 text-lg font-semibold">
                <XCircle aria-hidden className="size-5 text-destructive" />
                {t('compareBefore')}
              </h3>
              <ul className="mt-6 space-y-4">
                {COMPARE.map((key) => (
                  <li key={key} className="flex gap-3 text-muted-foreground">
                    <span
                      aria-hidden
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
                    />
                    {t(`compare.${key}Before`)}
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal
              delay={150}
              className="relative overflow-hidden rounded-2xl bg-ink p-6 text-ink-foreground shadow-lift sm:p-8"
            >
              <div
                aria-hidden
                className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-primary/40 blur-3xl"
              />
              <h3 className="relative flex items-center gap-2 text-lg font-semibold">
                <BadgeCheck aria-hidden className="size-5 text-ink-accent" />
                {t('compareAfter')}
              </h3>
              <ul className="relative mt-6 space-y-4">
                {COMPARE.map((key) => (
                  <li key={key} className="flex gap-3">
                    <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-accent" />
                    {t(`compare.${key}After`)}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how" className="border-y bg-card">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
            <Reveal className="max-w-2xl">
              <h2 id="how" className={sectionTitle}>
                {t('howTitle')}
              </h2>
              <p className="mt-3 text-muted-foreground">{t('howLead')}</p>
            </Reveal>
            <Reveal className="relative mt-12">
              {/* The line that joins the three steps on wide screens. */}
              <div
                aria-hidden
                className="reveal-draw absolute left-[16.6%] right-[16.6%] top-7 hidden h-px origin-left bg-gradient-to-r from-primary/10 via-primary/40 to-primary/10 md:block"
              />
              <ol className="relative grid gap-6 md:grid-cols-3">
                {steps.map((s, i) => (
                  <li key={s.title} className="relative text-center">
                    <span className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-brand">
                      <s.icon aria-hidden className="size-6" />
                    </span>
                    <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('step', { n: i + 1 })}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                    <p className="mx-auto mt-1.5 max-w-xs text-sm text-muted-foreground">
                      {s.body}
                    </p>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
        </section>

        {/* Features */}
        <section
          aria-labelledby="features"
          className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24"
        >
          <Reveal className="max-w-2xl">
            <h2 id="features" className={sectionTitle}>
              {t('featuresTitle')}
            </h2>
            <p className="mt-3 text-muted-foreground">{t('featuresLead')}</p>
          </Reveal>
          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f, i) => (
              <Reveal
                as="li"
                key={f.key}
                delay={(i % 3) * 110}
                className="group rounded-2xl border bg-card p-6 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift"
              >
                <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary transition-[color,background-color,transform] duration-200 group-hover:-rotate-6 group-hover:scale-110 group-hover:bg-primary group-hover:text-primary-foreground">
                  <f.icon aria-hidden className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold">{t(`features.${f.key}Title`)}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{t(`features.${f.key}Body`)}</p>
              </Reveal>
            ))}
          </ul>
        </section>

        {/* People */}
        <section aria-labelledby="people" className="border-y bg-card">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
            <Reveal className="max-w-2xl">
              <h2 id="people" className={sectionTitle}>
                {t('peopleTitle')}
              </h2>
              <p className="mt-3 text-muted-foreground">{t('peopleLead')}</p>
            </Reveal>
            <ul className="mt-12 grid gap-6 md:grid-cols-3">
              {people.map((p, i) => (
                <Reveal
                  as="li"
                  key={p.key}
                  delay={i * 130}
                  className="flex flex-col overflow-hidden rounded-2xl border bg-background"
                >
                  <div className="p-6">
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                        <p.icon aria-hidden className="size-5" />
                      </span>
                      <h3 className="text-lg font-semibold">{t(`people.${p.key}Title`)}</h3>
                    </div>
                    <p className="mt-3 text-sm text-muted-foreground">{t(`people.${p.key}Body`)}</p>
                  </div>
                  <div className="mt-auto border-t bg-gradient-to-b from-accent/60 to-background px-6 pt-6">
                    {p.mock}
                  </div>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* Trust */}
        <section
          aria-labelledby="trust"
          className="relative overflow-hidden bg-ink text-ink-foreground"
        >
          <div
            aria-hidden
            className="pointer-events-none anim-drift absolute -left-32 top-0 size-[26rem] rounded-full bg-primary/30 blur-3xl"
          />
          <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
            <h2 id="trust" className={sectionTitle}>
              {t('trustTitle')}
            </h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2">
              {trust.map((item, i) => (
                <Reveal
                  as="li"
                  key={item.key}
                  delay={i * 90}
                  className="flex gap-4 rounded-2xl bg-white/5 p-5 ring-1 ring-white/10"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-ink-accent">
                    <item.icon aria-hidden className="size-5" />
                  </span>
                  <p className="self-center text-ink-foreground/90">{t(`trust.${item.key}`)}</p>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* Questions */}
        <section aria-labelledby="faq" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 id="faq" className={sectionTitle}>
                {t('faqTitle')}
              </h2>
              <p className="mt-3 text-muted-foreground">{t('faqLead')}</p>
            </div>
            <Reveal delay={120} className="divide-y rounded-2xl border bg-card shadow-card">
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
            </Reveal>
          </div>
        </section>

        {/* Call to action */}
        <section aria-labelledby="cta" className="px-4 pb-20 sm:px-6 sm:pb-24">
          <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-ink px-6 py-14 text-center text-ink-foreground shadow-lift sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none anim-drift absolute -right-24 -top-32 size-96 rounded-full bg-primary/50 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-40 -left-24 size-80 rounded-full bg-ink-accent/20 blur-3xl"
            />
            <div className="relative">
              <CheckCircle2 aria-hidden className="mx-auto size-10 text-ink-accent" />
              <h2 id="cta" className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                {t('ctaTitle')}
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-ink-muted">{t('ctaBody')}</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link href="/register" className={primaryButton}>
                  {t('heroPrimary')}
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
                <Link href="/login" className={ghostOnDark}>
                  {t('heroSecondary')}
                </Link>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t bg-card">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-10 px-4 py-12 sm:grid-cols-3 sm:px-6 md:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="col-span-2 sm:col-span-3 md:col-span-1">
            <Logo href="/" />
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">{t('footerTagline')}</p>
          </div>
          <FooterColumn
            title={t('footerProduct')}
            links={[
              { href: '#how', label: t('navHow') },
              { href: '#features', label: t('navFeatures') },
              { href: '#faq', label: t('navFaq') },
              { href: '/help', label: tp('help') },
              { href: '/status', label: tp('status') },
            ]}
          />
          <FooterColumn
            title={t('footerAccount')}
            links={[
              { href: '/register', label: t('getStarted') },
              { href: '/login', label: t('signIn') },
            ]}
          />
          <FooterColumn
            title={t('footerLegal')}
            links={[
              { href: '/legal/terms', label: tl('termsTitle') },
              { href: '/legal/privacy', label: tl('privacyTitle') },
            ]}
          />
        </div>
        <div className="border-t">
          <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-muted-foreground sm:px-6">
            {t('footerRights', { year: new Date().getFullYear() })}
          </p>
        </div>
      </footer>
    </div>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: { href: string; label: string }[];
}) {
  return (
    <nav aria-label={title}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
        {links.map((l) => (
          <li key={l.href}>
            {l.href.startsWith('#') ? (
              <a href={l.href} className="hover:text-foreground hover:underline">
                {l.label}
              </a>
            ) : (
              <Link href={l.href} className="hover:text-foreground hover:underline">
                {l.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * An example job card in the hero, to show at a glance what WorkProof keeps for
 * each job. Decoration only: screen readers get the same story from the text.
 */
function JobPreview({ t }: { t: HomeT }) {
  const tasks = [t('preview.task1'), t('preview.task2'), t('preview.task3')];
  return (
    <div
      aria-hidden
      className="anim-card-in relative mx-auto w-full max-w-md select-none [animation-delay:250ms] lg:mx-0 lg:ml-auto"
    >
      <div className="anim-float relative [animation-delay:1.3s]">
        {/* A second card peeking out behind, so it reads as one of many jobs. */}
        <div className="absolute inset-x-6 -top-4 h-24 rounded-2xl bg-white/10 ring-1 ring-white/10" />
        <div className="relative rounded-2xl bg-card p-5 text-foreground shadow-lift ring-1 ring-white/10 sm:p-6">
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
            {tasks.map((task, i) => (
              <li key={task} className="flex items-center gap-2">
                <CheckCircle2
                  className="anim-pop size-4 shrink-0 text-success"
                  style={{ animationDelay: `${900 + i * 280}ms` }}
                />
                {task}
              </li>
            ))}
          </ul>
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[
              'from-sky-200 to-cyan-100',
              'from-slate-200 to-sky-100',
              'from-teal-100 to-sky-200',
            ].map((tone, i) => (
              <div
                key={tone}
                className={cn(
                  'anim-pop grid aspect-[4/3] place-items-center rounded-lg bg-gradient-to-br',
                  tone,
                )}
                style={{ animationDelay: `${1700 + i * 120}ms` }}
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
        <div className="anim-pop absolute -bottom-5 left-4 flex items-center gap-2 rounded-full bg-card [animation-delay:2.1s] px-4 py-2 text-sm font-semibold text-success shadow-lift ring-1 ring-black/5 sm:-left-6">
          <BadgeCheck className="size-5" />
          {t('preview.approved')}
        </div>
      </div>
    </div>
  );
}

/** Office view: a few example numbers, as on the overview page. Decoration only. */
function OfficeMock({ t }: { t: HomeT }) {
  const tiles = [
    { label: t('mock.jobsToday'), value: '12' },
    { label: t('mock.awaiting'), value: '3' },
    { label: t('mock.owed'), value: 'LKR 84,500' },
  ];
  const bars = [40, 65, 50, 80, 60, 90, 70, 55, 85];
  return (
    <div aria-hidden className="select-none rounded-t-xl border border-b-0 bg-card p-4 shadow-card">
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((tile, i) => (
          <div
            key={tile.label}
            className={cn('rounded-lg bg-background p-2', i === 2 && 'col-span-2')}
          >
            <p className="truncate text-[11px] text-muted-foreground">{tile.label}</p>
            <p className="mt-0.5 truncate text-sm font-bold">{tile.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-12 items-end gap-1.5">
        {bars.map((h, i) => (
          <div
            key={i}
            className="reveal-grow flex-1 origin-bottom rounded-t bg-primary/70"
            style={{ height: `${h}%`, animationDelay: `${300 + i * 70}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

/** Field staff view: today's jobs on a phone. Decoration only. */
function StaffMock({ t }: { t: HomeT }) {
  const jobs = [
    { title: t('mock.job1'), time: '9:00' },
    { title: t('mock.job2'), time: '13:30' },
  ];
  return (
    <div
      aria-hidden
      className="mx-auto w-48 select-none rounded-t-[1.75rem] border-[6px] border-b-0 border-ink bg-card px-3 pb-3 pt-4 shadow-card"
    >
      <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
      <p className="text-xs font-semibold">{t('mock.today')}</p>
      <ul className="mt-2 space-y-1.5">
        {jobs.map((job) => (
          <li
            key={job.title}
            className="flex items-center justify-between gap-2 rounded-lg bg-background px-2 py-1.5"
          >
            <span className="truncate text-[11px] font-medium">{job.title}</span>
            <span className="text-[11px] text-muted-foreground">{job.time}</span>
          </li>
        ))}
      </ul>
      <div className="anim-pulse-ring mt-3 rounded-lg bg-primary py-1.5 text-center text-[11px] font-semibold text-primary-foreground">
        {t('mock.start')}
      </div>
    </div>
  );
}

/** Customer view: approving finished work. Decoration only. */
function CustomerMock({ t }: { t: HomeT }) {
  return (
    <div aria-hidden className="select-none rounded-t-xl border border-b-0 bg-card p-4 shadow-card">
      <p className="text-sm font-semibold">{t('mock.approveAsk')}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="grid aspect-[4/3] place-items-center rounded-lg bg-gradient-to-br from-sky-200 to-cyan-100">
          <Camera className="size-4 text-slate-500" />
        </div>
        <div className="grid aspect-[4/3] place-items-center rounded-lg bg-gradient-to-br from-teal-100 to-sky-200">
          <Camera className="size-4 text-slate-500" />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] font-semibold">
        <div className="rounded-lg bg-success py-1.5 text-center text-white">
          {t('mock.approve')}
        </div>
        <div className="rounded-lg border py-1.5 text-center">{t('mock.changes')}</div>
      </div>
    </div>
  );
}

import {
  AlarmClock,
  ArrowRight,
  CalendarCheck2,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  FileText,
  FolderPlus,
  Hammer,
  Hourglass,
  ListTodo,
  Plus,
  ReceiptText,
  ShieldCheck,
  UserPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { OnboardingChecklist } from '@/features/company/components/OnboardingChecklist';
import type { Onboarding } from '@/features/company/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';
import { cn } from '@/lib/utils';

interface OverviewData {
  meta: { timeZone: string; currency: string; generatedAt: string };
  pipeline: Record<string, number>;
  jobsToday: number;
  overdueJobs: number;
  pendingApprovals: number;
  receivables: { outstanding: string; overdue: string } | null;
}

/**
 * The job lifecycle as four plain phases (spec §7): plan the work, do it, check
 * it (inspection and customer approval), done. Every stage stays visible inside.
 */
const PHASES: {
  key: 'plan' | 'do' | 'check' | 'done';
  icon: LucideIcon;
  stages: string[];
  tone: string;
}[] = [
  { key: 'plan', icon: ListTodo, stages: ['DRAFT', 'SCHEDULED', 'ASSIGNED'], tone: 'bg-sky-500' },
  { key: 'do', icon: Hammer, stages: ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'], tone: 'bg-primary' },
  {
    key: 'check',
    icon: ClipboardCheck,
    stages: ['SUBMITTED', 'AWAITING_APPROVAL', 'REWORK_REQUIRED'],
    tone: 'bg-warning',
  },
  { key: 'done', icon: ShieldCheck, stages: ['COMPLETED'], tone: 'bg-success' },
];

/** Money with thousands separators for reading at a glance; the amount itself is unchanged. */
const grouped = (amount: string, locale: string) => {
  const [whole, cents] = amount.split('.');
  const n = new Intl.NumberFormat(locale).format(Number(whole));
  return cents !== undefined ? `${n}.${cents}` : n;
};

/** Morning, afternoon or evening where the company is. */
function partOfDay(timeZone: string) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone }).format(
      new Date(),
    ),
  );
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

/** Company overview (spec F13: KPIs, job pipeline, overdue work, approvals, receivables). */
export default async function OverviewPage() {
  const me = await requireSession();
  const t = await getTranslations('overview');
  const tn = await getTranslations('nav');
  const ts = await getTranslations('status.job');
  const tc = await getTranslations('common');
  const locale = await getLocale();
  const perms = me.membership?.permissions ?? [];
  const tz = me.activeTenant.timezone;
  const [onboarding, data] = await Promise.all([
    perms.includes('company.read')
      ? serverGet<Onboarding>('/company/onboarding')
      : Promise.resolve(null),
    serverGet<OverviewData>('/reports/overview'),
  ]);

  const kpis: {
    label: string;
    value: string;
    href: string;
    icon: LucideIcon;
    tint: string;
    alert?: boolean;
  }[] = data
    ? [
        {
          label: t('jobsToday'),
          value: String(data.jobsToday),
          href: '/app/calendar?view=day',
          icon: CalendarCheck2,
          tint: 'bg-sky-50 text-sky-700',
        },
        {
          label: t('overdue'),
          value: String(data.overdueJobs),
          href: '/app/jobs',
          icon: AlarmClock,
          tint: 'bg-rose-50 text-rose-700',
          alert: data.overdueJobs > 0,
        },
        {
          label: t('approvals'),
          value: String(data.pendingApprovals),
          href: '/app/approvals',
          icon: Hourglass,
          tint: 'bg-amber-50 text-amber-800',
        },
        ...(data.receivables
          ? [
              {
                label: t('outstanding'),
                value: `${grouped(data.receivables.outstanding, locale)} ${data.meta.currency}`,
                href: '/app/invoices',
                icon: Wallet,
                tint: 'bg-emerald-50 text-emerald-800',
              },
              {
                label: t('overdueMoney'),
                value: `${grouped(data.receivables.overdue, locale)} ${data.meta.currency}`,
                href: '/app/invoices?status=OVERDUE',
                icon: ReceiptText,
                tint: 'bg-rose-50 text-rose-700',
                alert: Number(data.receivables.overdue) > 0,
              },
            ]
          : []),
      ]
    : [];

  const quick = [
    { href: '/app/jobs/new', label: tc('newJob'), icon: Plus, perm: 'job.create' },
    { href: '/app/customers', label: t('quick.customer'), icon: UserPlus, perm: 'customer.create' },
    { href: '/app/quotes?new', label: t('quick.quote'), icon: FilePlus2, perm: 'quote.create' },
    { href: '/app/invoices?new', label: t('quick.invoice'), icon: FileText, perm: 'invoice.issue' },
    { href: '/app/projects?new', label: t('quick.project'), icon: FolderPlus, perm: 'job.create' },
  ].filter((q) => perms.includes(q.perm));

  const total = data
    ? PHASES.flatMap((p) => p.stages).reduce((n, s) => n + (data.pipeline[s] ?? 0), 0)
    : 0;
  const today = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: tz }).format(
    new Date(),
  );

  return (
    <div className="space-y-7">
      {/* A personal welcome with the day and the company, instead of a bare title. */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{today}</p>
          <h1 className="mt-1 text-[1.7rem] font-bold leading-tight tracking-tight sm:text-3xl">
            {t(`greeting.${partOfDay(tz)}`, { name: me.user.name.split(' ')[0] ?? me.user.name })}
          </h1>
          <p className="mt-1.5 text-[0.95rem] text-muted-foreground">
            {tn('overview')} · {me.activeTenant.name}
          </p>
        </div>
      </header>

      {onboarding && onboarding.completed < onboarding.total && (
        <OnboardingChecklist data={onboarding} compact />
      )}

      {data && (
        <>
          <ul
            className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5"
            aria-label={t('kpis')}
          >
            {kpis.map((k) => (
              <li key={k.label}>
                <Link
                  href={k.href}
                  className={cn(
                    'group flex h-full flex-col rounded-2xl border bg-card p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift sm:p-5',
                    k.alert && 'border-destructive/40 ring-1 ring-destructive/20',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn('grid size-10 place-items-center rounded-xl', k.tint)}>
                      <k.icon aria-hidden className="size-5" />
                    </span>
                    {k.alert ? (
                      <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive sm:text-xs">
                        {t('attention')}
                      </span>
                    ) : (
                      <ChevronRight
                        aria-hidden
                        className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      />
                    )}
                  </div>
                  <p className="mt-3 text-sm font-medium text-muted-foreground sm:mt-4">
                    {k.label}
                  </p>
                  <p
                    className="mt-0.5 text-xl font-bold leading-tight tabular-nums tracking-tight sm:text-[1.4rem] xl:whitespace-nowrap"
                    data-testid="kpi"
                  >
                    {k.value}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          <section
            aria-labelledby="pipeline-heading"
            className="rounded-2xl border bg-card p-5 shadow-card sm:p-6"
          >
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="pipeline-heading" className="text-lg font-semibold">
                  {t('pipeline')}
                </h2>
                <p className="text-sm text-muted-foreground">{t('pipelineHint')}</p>
              </div>
              <Link
                href="/app/jobs?status=all"
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                {t('allJobs', { count: total })}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>

            {/* One bar for the whole pipeline: how the work is spread across the phases. */}
            {total > 0 && (
              <div aria-hidden className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-muted">
                {PHASES.map((p) => {
                  const n = p.stages.reduce((s, x) => s + (data.pipeline[x] ?? 0), 0);
                  return n ? (
                    <span
                      key={p.key}
                      className={p.tone}
                      style={{ width: `${(n / total) * 100}%` }}
                    />
                  ) : null;
                })}
              </div>
            )}

            <ol className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {PHASES.map((p, i) => {
                const n = p.stages.reduce((s, x) => s + (data.pipeline[x] ?? 0), 0);
                return (
                  <li key={p.key} className="relative rounded-xl border bg-background/60 p-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'grid size-9 place-items-center rounded-lg text-white',
                          p.tone,
                        )}
                        aria-hidden
                      >
                        <p.icon className="size-[18px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold">
                          <span className="text-muted-foreground">{i + 1}.</span>{' '}
                          {t(`phase.${p.key}`)}
                        </h3>
                        <p className="text-xs text-muted-foreground">{t(`phase.${p.key}Hint`)}</p>
                      </div>
                      <span className="text-2xl font-bold tabular-nums">{n}</span>
                    </div>
                    <ul className="mt-3 space-y-1">
                      {p.stages.map((s) => (
                        <li key={s}>
                          <Link
                            href={`/app/jobs?status=${s}`}
                            className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                          >
                            <span>{ts(s)}</span>
                            <span className="font-semibold tabular-nums">
                              {data.pipeline[s] ?? 0}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ol>
          </section>

          {quick.length > 0 && (
            <section aria-labelledby="quick-heading" className="space-y-3">
              <h2 id="quick-heading" className="text-lg font-semibold">
                {t('quick.title')}
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {quick.map((q) => (
                  <li key={q.href}>
                    <Link
                      href={q.href}
                      className="group flex items-center gap-3 rounded-xl border bg-card p-4 text-sm font-semibold shadow-card transition-all hover:border-primary/40 hover:shadow-lift"
                    >
                      <span className="grid size-9 place-items-center rounded-lg bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                        <q.icon aria-hidden className="size-[18px]" />
                      </span>
                      {q.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            {t('meta', {
              timeZone: data.meta.timeZone,
              currency: data.meta.currency,
              when: new Date(data.meta.generatedAt).toLocaleString(locale, { timeZone: tz }),
            })}
          </p>
        </>
      )}
    </div>
  );
}

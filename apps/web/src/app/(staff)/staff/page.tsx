import { AlertTriangle, ArrowRight, Camera, Clock, MapPin, Plus } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { canAccess } from '@workproof/shared';
import { JobStatusBadge } from '@/components/shared/StatusBadge';
import { formatTime, todayIn, utcToZoned, formatWhen } from '@/features/jobs/time';
import type { Job, JobSummary } from '@/features/jobs/types';
import { SaveForOffline } from '@/features/staff/components/SaveForOffline';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';
import { getViewerAccess } from '@/lib/viewer';

const ACTIVE = 'SCHEDULED,ASSIGNED,ACCEPTED,IN_PROGRESS,ON_HOLD,REWORK_REQUIRED';

/**
 * Staff home, "My work" (spec F8, §5): today's jobs, the next job, urgent alerts
 * and the sync state (in the layout). Capture evidence and new job are one tap
 * from here, so both stay within two taps.
 */
export default async function StaffHomePage() {
  const me = await requireSession();
  const t = await getTranslations('staff');
  const locale = await getLocale();
  const tz = me.activeTenant.timezone;
  const access = await getViewerAccess('staff');
  const mine = (await serverGet<JobSummary[]>(`/jobs?mine=true&status=${ACTIVE}&limit=50`)) ?? [];

  const today = todayIn(tz);
  const now = new Date().toISOString();
  const working = mine.filter((j) =>
    ['IN_PROGRESS', 'ON_HOLD', 'REWORK_REQUIRED'].includes(j.status),
  );
  const todays = mine.filter(
    (j) =>
      !working.includes(j) && j.scheduledStart && utcToZoned(j.scheduledStart, tz).day === today,
  );
  const next = mine
    .filter(
      (j) =>
        j.scheduledStart && j.scheduledStart > now && !working.includes(j) && !todays.includes(j),
    )
    .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!))[0];
  const alerts = mine.filter((j) => j.status === 'REWORK_REQUIRED' || j.overdue);

  // Full details of current and today's jobs, kept on the phone for offline reading.
  const forOffline = (
    await Promise.all(
      [...working, ...todays].slice(0, 15).map((j) => serverGet<Job>(`/jobs/${j.id}`)),
    )
  ).filter((j): j is Job => !!j);

  const actions = [
    {
      href: '/staff/capture',
      label: t('captureEvidence'),
      icon: Camera,
      show: canAccess({ permission: 'evidence.upload' }, access),
    },
    {
      href: '/staff/jobs/new',
      label: t('newJob'),
      icon: Plus,
      show: canAccess({ permission: 'job.create' }, access),
    },
  ].filter((a) => a.show);

  // The one job that matters most right now: the one under way, else today's first, else the next.
  const featured = working[0] ?? todays[0] ?? next;
  const featuredKind = working[0] ? 'now' : todays[0] ? 'today' : 'next';
  const rest = (list: JobSummary[]) => list.filter((j) => j !== featured);

  const card = (j: JobSummary) => (
    <li key={j.id}>
      <Link
        href={`/staff/jobs/${j.id}`}
        className="flex gap-4 rounded-2xl border bg-card p-4 shadow-card transition-all hover:border-primary/40 hover:shadow-lift"
        data-testid="staff-job"
      >
        {/* Time first: the question on site is always "what's at what time?" */}
        <div className="w-[4.5rem] shrink-0 whitespace-nowrap border-r pr-3 text-center">
          {j.scheduledStart ? (
            <>
              <p className="text-sm font-bold tabular-nums">
                {formatTime(j.scheduledStart, locale, tz)}
              </p>
              {j.scheduledEnd && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {formatTime(j.scheduledEnd, locale, tz)}
                </p>
              )}
            </>
          ) : (
            <Clock aria-hidden className="mx-auto size-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold leading-snug">
              <span className="text-muted-foreground">{j.number}</span> {j.title}
            </p>
            <JobStatusBadge status={j.status} />
          </div>
          <p className="mt-1 flex items-center gap-1 truncate text-sm text-muted-foreground">
            <MapPin aria-hidden className="size-3.5 shrink-0" />
            {j.customer.name}
            {j.site ? ` · ${j.site.address}` : ''}
          </p>
        </div>
      </Link>
    </li>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SaveForOffline userId={me.user.id} jobs={forOffline} />
      <header>
        <p className="text-sm font-medium text-muted-foreground">
          {new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: tz }).format(new Date())}
        </p>
        <h1 className="mt-1 text-[1.7rem] font-bold leading-tight tracking-tight">{t('myWork')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('summary', { today: todays.length + working.length, alerts: alerts.length })}
        </p>
      </header>

      {featured && (
        <Link
          href={`/staff/jobs/${featured.id}`}
          className="relative block overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-[hsl(205_80%_22%)] p-6 text-primary-foreground shadow-brand"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-white/10"
          />
          <p className="relative inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider">
            {featuredKind === 'now' && (
              <span aria-hidden className="size-2 animate-pulse rounded-full bg-emerald-300" />
            )}
            {t(`featured.${featuredKind}`)}
          </p>
          <p className="relative mt-4 text-xl font-bold leading-snug">
            {featured.number} · {featured.title}
          </p>
          <p className="relative mt-1 text-sm text-white/85">
            {featured.customer.name}
            {featured.site ? ` · ${featured.site.address}` : ''}
          </p>
          {featured.scheduledStart && (
            <p className="relative mt-3 flex items-center gap-1.5 text-sm font-medium">
              <Clock aria-hidden className="size-4" />
              {featuredKind === 'next'
                ? formatWhen(featured.scheduledStart, locale, tz)
                : `${formatTime(featured.scheduledStart, locale, tz)}${
                    featured.scheduledEnd
                      ? ` – ${formatTime(featured.scheduledEnd, locale, tz)}`
                      : ''
                  }`}
            </p>
          )}
          <span className="relative mt-5 inline-flex h-touch items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-primary">
            {t('featured.open')}
            <ArrowRight aria-hidden className="size-4" />
          </span>
        </Link>
      )}

      {actions.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {actions.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-24 flex-col items-center justify-center gap-2.5 rounded-2xl border bg-card p-3 text-sm font-semibold shadow-card transition-all hover:border-primary/40 hover:shadow-lift"
            >
              <span className="grid size-11 place-items-center rounded-xl bg-accent text-primary">
                <Icon aria-hidden className="size-6" />
              </span>
              {label}
            </Link>
          ))}
        </div>
      )}

      {alerts.length > 0 && (
        <section
          aria-labelledby="alerts-heading"
          className="rounded-2xl border border-warning/40 bg-warning/10 p-4"
        >
          <h2 id="alerts-heading" className="flex items-center gap-2 text-sm font-bold">
            <AlertTriangle aria-hidden className="size-4 text-[hsl(28_90%_32%)]" />
            {t('alerts')}
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm">
            {alerts.map((j) => (
              <li key={j.id}>
                <Link
                  href={`/staff/jobs/${j.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {t(j.status === 'REWORK_REQUIRED' ? 'alertRework' : 'alertOverdue', {
                    job: `${j.number} ${j.title}`,
                  })}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {rest(working).length > 0 && (
        <section aria-labelledby="working-heading" className="space-y-2">
          <h2
            id="working-heading"
            className="text-sm font-bold uppercase tracking-wider text-muted-foreground"
          >
            {t('underWay')}
          </h2>
          <ul className="space-y-2.5">{rest(working).map(card)}</ul>
        </section>
      )}

      <section aria-labelledby="today-heading" className="space-y-2">
        <h2
          id="today-heading"
          className="text-sm font-bold uppercase tracking-wider text-muted-foreground"
        >
          {t('today')}
        </h2>
        {todays.length === 0 ? (
          <p className="rounded-2xl border border-dashed bg-card/60 p-6 text-center text-sm text-muted-foreground">
            {t('noJobs')}
          </p>
        ) : rest(todays).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('onlyFeatured')}</p>
        ) : (
          <ul className="space-y-2.5">{rest(todays).map(card)}</ul>
        )}
      </section>

      {next && next !== featured && (
        <section aria-labelledby="next-heading" className="space-y-2">
          <h2
            id="next-heading"
            className="text-sm font-bold uppercase tracking-wider text-muted-foreground"
          >
            {t('nextJob', { when: formatWhen(next.scheduledStart, locale, tz) ?? '' })}
          </h2>
          <ul>{card(next)}</ul>
        </section>
      )}
    </div>
  );
}

import { prisma, withTenant } from '@workproof/db';
import type { TimeQuery } from '@workproof/shared';
import { dayIn, dayStart, nextDay } from '../../common/dates';
import { AppError } from '../../common/errors/app-error';
import type { AuthContext } from '../../types/express';

/**
 * Staff time (spec §5 Staff PWA "Time", §7 "records materials/time"): how long
 * each of my jobs was in progress, worked out from the job's own recorded
 * start, pause, resume and submit events. Nothing extra to clock in or out; the
 * figures are as accurate as those taps.
 */

const STARTS = new Set(['job.started', 'job.resumed', 'job.rework_started']);
const STOPS = new Set(['job.paused', 'job.submitted', 'job.completed', 'job.cancelled']);

interface Span {
  jobId: string;
  start: Date;
  end: Date;
  /** Still in progress: the span runs up to now. */
  open: boolean;
}

/** Cuts a span at midnights in the time zone so each piece belongs to one day. */
function byDay(span: Span, timeZone: string) {
  const pieces: (Span & { day: string })[] = [];
  let start = span.start;
  while (start < span.end) {
    const day = dayIn(start, timeZone);
    const midnight = dayStart(nextDay(day), timeZone);
    const end = midnight < span.end ? midnight : span.end;
    pieces.push({ ...span, start, end, day });
    start = end;
  }
  return pieces;
}

const minutes = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

export async function myTime(auth: AuthContext, q: TimeQuery, now = new Date()) {
  if (auth.customerId !== null) throw AppError.forbidden();
  // Outside the transaction: the global client must not run inside one.
  const { timezone } = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true },
  });
  const from = dayStart(q.from, timezone);
  const to = dayStart(nextDay(q.to), timezone);

  const { jobs, events } = await withTenant(auth.tenantId, async (tx) => {
    const jobs = await tx.job.findMany({
      where: {
        assignments: { some: { userId: auth.userId, assignmentStatus: { not: 'REMOVED' } } },
        startedAt: { not: null, lt: to },
      },
      select: {
        id: true,
        jobNumber: true,
        title: true,
        status: true,
        customer: { select: { name: true } },
      },
      take: 500,
    });
    const events = jobs.length
      ? await tx.activityEvent.findMany({
          where: {
            entityType: 'job',
            entityId: { in: jobs.map((j) => j.id) },
            action: { in: [...STARTS, ...STOPS] },
            occurredAt: { lt: to },
          },
          select: { entityId: true, action: true, occurredAt: true },
          orderBy: { occurredAt: 'asc' },
        })
      : [];
    return { jobs, events };
  });

  // Rebuild each job's in-progress spans from its events.
  const spans: Span[] = [];
  const openSince = new Map<string, Date>();
  for (const e of events) {
    if (STARTS.has(e.action)) {
      if (!openSince.has(e.entityId)) openSince.set(e.entityId, e.occurredAt);
    } else {
      const since = openSince.get(e.entityId);
      if (since) {
        spans.push({ jobId: e.entityId, start: since, end: e.occurredAt, open: false });
        openSince.delete(e.entityId);
      }
    }
  }
  const until = now < to ? now : to;
  for (const [jobId, since] of openSince) {
    if (since < until) spans.push({ jobId, start: since, end: until, open: true });
  }

  // Keep the part inside the asked-for days, then split by day.
  const pieces = spans
    .map((s) => ({ ...s, start: s.start < from ? from : s.start, end: s.end > to ? to : s.end }))
    .filter((s) => s.end > s.start)
    .flatMap((s) => byDay(s, timezone));

  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const days = new Map<string, typeof pieces>();
  for (const p of pieces) days.set(p.day, [...(days.get(p.day) ?? []), p]);

  const result = [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => ({
      day,
      minutes: list.reduce((n, p) => n + minutes(p.start, p.end), 0),
      entries: list
        .sort((a, b) => a.start.getTime() - b.start.getTime())
        .map((p) => {
          const j = jobById.get(p.jobId)!;
          return {
            job: {
              id: j.id,
              number: `J-${j.jobNumber}`,
              title: j.title,
              customer: j.customer.name,
              status: j.status,
            },
            start: p.start.toISOString(),
            end: p.end.toISOString(),
            minutes: minutes(p.start, p.end),
            open: p.open,
          };
        }),
    }));

  return {
    from: q.from,
    to: q.to,
    timeZone: timezone,
    totalMinutes: result.reduce((n, d) => n + d.minutes, 0),
    days: result,
  };
}

import { prisma, withTenant } from '@workproof/db';
import { formatJobNumber } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { hashToken, newToken } from '../../common/security/tokens';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';
import { secretsFor } from '../integrations/integrations.service';

/**
 * Personal calendar feeds (spec F14 "Calendar"). Each person can turn on a
 * private iCalendar address that Google Calendar, Outlook or Apple Calendar
 * subscribe to; it lists the jobs they are assigned to. Only a hash of the
 * address is kept, and making a new one stops the old one working. The company
 * switches the feature on under Integrations.
 */

type Ctx = { auth: AuthContext; requestId: string };

const PAST_DAYS = 30;
const AHEAD_DAYS = 180;
const MAX_EVENTS = 500;
const HIDDEN = ['DRAFT', 'CANCELLED', 'ARCHIVED'] as const;

const feedUrl = (token: string) => `${env.APP_URL}/api/v1/calendar-feeds/${token}.ics`;

async function switchedOn(tenantId: string) {
  return !!(await secretsFor(tenantId, 'calendar'));
}

/** GET /calendar-feeds/me: whether the company offers feeds and whether mine is on. */
export async function status(auth: AuthContext) {
  const m = await prisma.membership.findUnique({
    where: { tenantId_userId: { tenantId: auth.tenantId, userId: auth.userId } },
    select: { calendarTokenHash: true },
  });
  return { available: await switchedOn(auth.tenantId), active: !!m?.calendarTokenHash, url: null };
}

/** POST /calendar-feeds/me: a new private address (shown once). Any old one stops working. */
export async function create(ctx: Ctx) {
  const { auth } = ctx;
  if (!(await switchedOn(auth.tenantId))) {
    throw new AppError(
      'CONFLICT',
      'Calendar feeds are not switched on for this company. An admin can turn them on in Settings > Integrations.',
    );
  }
  const token = newToken(32);
  await prisma.membership.update({
    where: { tenantId_userId: { tenantId: auth.tenantId, userId: auth.userId } },
    data: { calendarTokenHash: hashToken(token) },
  });
  await withTenant(auth.tenantId, (tx) =>
    recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'user',
      entityId: auth.userId,
      action: 'user.calendar_feed_created',
      requestId: ctx.requestId,
    }),
  );
  return { available: true, active: true, url: feedUrl(token) };
}

/** DELETE /calendar-feeds/me: the address stops working. */
export async function remove(ctx: Ctx) {
  const { auth } = ctx;
  const { count } = await prisma.membership.updateMany({
    where: { tenantId: auth.tenantId, userId: auth.userId, calendarTokenHash: { not: null } },
    data: { calendarTokenHash: null },
  });
  if (count) {
    await withTenant(auth.tenantId, (tx) =>
      recordActivity(tx, {
        tenantId: auth.tenantId,
        actorId: auth.userId,
        entityType: 'user',
        entityId: auth.userId,
        action: 'user.calendar_feed_removed',
        requestId: ctx.requestId,
      }),
    );
  }
  return { available: await switchedOn(auth.tenantId), active: false, url: null };
}

/**
 * GET /calendar-feeds/:token.ics: the feed itself. Unknown or old addresses, a
 * person no longer active, or a company that turned feeds off all get 404.
 */
export async function feed(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw AppError.notFound();
  const m = await prisma.membership.findUnique({
    where: { calendarTokenHash: hashToken(token) },
    include: { tenant: { select: { name: true, status: true } } },
  });
  if (!m || m.status !== 'ACTIVE' || m.tenant.status !== 'ACTIVE') throw AppError.notFound();
  if (!(await switchedOn(m.tenantId))) throw AppError.notFound();
  const now = Date.now();
  const jobs = await withTenant(m.tenantId, (tx) =>
    tx.job.findMany({
      where: {
        status: { notIn: [...HIDDEN] },
        scheduledStart: {
          gte: new Date(now - PAST_DAYS * 86_400_000),
          lte: new Date(now + AHEAD_DAYS * 86_400_000),
        },
        assignments: { some: { userId: m.userId, assignmentStatus: { not: 'REMOVED' } } },
      },
      select: {
        id: true,
        jobNumber: true,
        title: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
        updatedAt: true,
        customer: { select: { name: true } },
        site: { select: { label: true, address: true } },
      },
      orderBy: { scheduledStart: 'asc' },
      take: MAX_EVENTS,
    }),
  );
  return toIcs(
    `${m.tenant.name} (WorkProof)`,
    jobs.map((j) => {
      const start = j.scheduledStart!;
      return {
        uid: `${j.id}@workproof`,
        start,
        end:
          j.scheduledEnd && j.scheduledEnd > start
            ? j.scheduledEnd
            : new Date(start.getTime() + 3_600_000),
        stamp: j.updatedAt,
        summary: `${formatJobNumber(j.jobNumber)} ${j.title}`,
        location: j.site ? `${j.site.label}, ${j.site.address}` : '',
        // No access notes or gate codes: outside calendars are not ours to protect.
        description: `${j.customer.name}\n${env.APP_URL}/go/job/${j.id}`,
        url: `${env.APP_URL}/go/job/${j.id}`,
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// iCalendar (RFC 5545)
// ---------------------------------------------------------------------------

interface IcsEvent {
  uid: string;
  start: Date;
  end: Date;
  stamp: Date;
  summary: string;
  location: string;
  description: string;
  url: string;
}

const icsTime = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Escapes text values: backslash, semicolon, comma and new lines. */
export function icsText(s: string) {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds lines longer than 75 bytes (continuation lines start with a space). */
export function fold(line: string) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    const max = out.length === 0 ? 75 : 74;
    if (size + n > max) {
      out.push(cur);
      cur = '';
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function toIcs(name: string, events: IcsEvent[]) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WorkProof//Jobs//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`,
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${icsTime(e.stamp)}`,
      `DTSTART:${icsTime(e.start)}`,
      `DTEND:${icsTime(e.end)}`,
      `SUMMARY:${icsText(e.summary)}`,
      ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
      `DESCRIPTION:${icsText(e.description)}`,
      `URL:${e.url}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

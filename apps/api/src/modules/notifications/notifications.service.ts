import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  NOTIFICATION_EVENT_KEYS,
  formatJobNumber,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationPreferencesInput,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import { logger } from '../../common/logger';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';

/** What a notification is about. Shown in the app and used to build emails. */
export interface NotificationPayload {
  jobId?: string;
  jobNumber?: number;
  title?: string;
  reason?: string | null;
  scheduledStart?: string | null;
  /** Who did it, by name, for "Anoma submitted J-1001". */
  actorName?: string | null;
}

export interface NotifyInput {
  tenantId: string;
  eventType: NotificationEvent;
  userIds: readonly string[];
  payload: NotificationPayload;
  /** Same key + person + channel = sent once, however often the event repeats. */
  dedupeKey: string;
  /** The person who caused the event is not told about their own action. */
  excludeUserId?: string | null;
}

/**
 * Writes the notifications for one event inside the change's own transaction
 * (spec §17), so they exist exactly when the change does. In-app messages are
 * ready at once; emails are returned to be sent after the transaction commits.
 */
export async function queueNotifications(tx: TenantTx, n: NotifyInput): Promise<string[]> {
  const userIds = [...new Set(n.userIds)].filter((id) => id !== n.excludeUserId);
  if (userIds.length === 0) return [];

  const prefs = await tx.notificationPreference.findMany({
    where: { tenantId: n.tenantId, userId: { in: userIds }, eventType: n.eventType },
  });
  const choice = new Map(prefs.map((p) => [`${p.userId}:${p.channel}`, p.enabled]));
  const defaults: readonly NotificationChannel[] = NOTIFICATION_EVENTS[n.eventType].defaults;

  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const userId of userIds) {
    for (const channel of NOTIFICATION_CHANNELS) {
      const enabled = choice.get(`${userId}:${channel}`) ?? defaults.includes(channel);
      if (!enabled) continue;
      rows.push({
        tenantId: n.tenantId,
        userId,
        channel,
        eventType: n.eventType,
        status: channel === 'IN_APP' ? 'SENT' : 'PENDING',
        sentAt: channel === 'IN_APP' ? new Date() : null,
        payload: n.payload as Prisma.InputJsonValue,
        dedupeKey: n.dedupeKey,
      });
    }
  }
  if (rows.length === 0) return [];
  const created = await tx.notification.createManyAndReturn({
    data: rows,
    skipDuplicates: true,
    select: { id: true, channel: true },
  });
  return created.filter((c) => c.channel === 'EMAIL').map((c) => c.id);
}

const MAX_ATTEMPTS = 5;

function emailFor(eventType: string, p: NotificationPayload, company: string) {
  const job = p.jobNumber ? `${formatJobNumber(p.jobNumber)} ${p.title ?? ''}`.trim() : '';
  const staffLink = p.jobId ? `${env.APP_URL}/staff/jobs/${p.jobId}` : env.APP_URL;
  const appLink = p.jobId ? `${env.APP_URL}/app/jobs/${p.jobId}` : env.APP_URL;
  const when = p.scheduledStart ? `\nScheduled: ${new Date(p.scheduledStart).toUTCString()}` : '';
  switch (eventType) {
    case 'job.assigned':
      return {
        subject: `New job for you: ${job}`,
        text: `${company} has assigned you a job: ${job}.${when}\n\nOpen it: ${staffLink}`,
      };
    case 'job.submitted':
      return {
        subject: `Work submitted: ${job}`,
        text: `${p.actorName ?? 'A team member'} submitted ${job} for review.\n\nReview it: ${appLink}`,
      };
    case 'job.issue_reported':
      return {
        subject: `Problem reported on ${job}`,
        text: `${p.actorName ?? 'A team member'} reported a problem on ${job}:\n\n${p.reason ?? ''}\n\nOpen the job: ${appLink}`,
      };
    case 'customer.request_received':
      return {
        subject: `New request from ${p.actorName ?? 'a customer'}: ${p.title ?? ''}`,
        text: `${p.actorName ?? 'A customer'} sent a request through the customer portal:

${p.title ?? ''}
${p.reason ?? ''}

Open it: ${env.APP_URL}/app/requests`,
      };
    default:
      return {
        subject: `Update on ${job || 'your work'}`,
        text: `There is an update on ${job || 'your work'} at ${company}.\n\nOpen it: ${appLink}`,
      };
  }
}

/**
 * Sends queued emails. A failure is recorded on the notification (status FAILED,
 * the error and the attempt count) and retried later by `retryFailedEmails`;
 * it never fails the request that caused it.
 */
export async function deliverEmails(tenantId: string, ids: readonly string[]) {
  if (ids.length === 0) return;
  try {
    // Notifications are under RLS: read them through their own company.
    const rows = await withTenant(tenantId, (tx) =>
      tx.notification.findMany({ where: { id: { in: [...ids] }, status: 'PENDING' } }),
    );
    for (const row of rows) await deliverOne(row);
  } catch (err) {
    // Never fail the change that caused the email; the sweep retries what is left.
    logger.error({ err: (err as Error).message, tenantId }, 'email notifications not delivered');
  }
}

type NotificationRow = Prisma.NotificationGetPayload<object>;

async function deliverOne(n: NotificationRow) {
  const [user, tenant] = await Promise.all([
    prisma.user.findUnique({ where: { id: n.userId }, select: { email: true } }),
    prisma.tenant.findUnique({ where: { id: n.tenantId }, select: { name: true } }),
  ]);
  let status: 'SENT' | 'FAILED' | 'SKIPPED' = 'SENT';
  let error: string | null = null;
  if (!user) {
    status = 'SKIPPED';
    error = 'user not found';
  } else {
    try {
      const msg = emailFor(
        n.eventType,
        n.payload as NotificationPayload,
        tenant?.name ?? 'WorkProof',
      );
      await mailer.send({ to: user.email, ...msg });
    } catch (err) {
      status = 'FAILED';
      error = (err as Error).message.slice(0, 500);
    }
  }
  await withTenant(n.tenantId, (tx) =>
    tx.notification.update({
      where: { id: n.id },
      data: {
        status,
        error,
        attempts: { increment: 1 },
        sentAt: status === 'SENT' ? new Date() : null,
      },
    }),
  );
  if (status === 'FAILED') {
    logger.warn(
      { notificationId: n.id, attempts: n.attempts + 1, error },
      'email notification failed',
    );
  }
}

/** Run by the sweep: retries failed emails with a growing wait, up to five attempts. */
export async function retryFailedEmails(tenantId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.notification.findMany({
      where: {
        channel: 'EMAIL',
        status: { in: ['FAILED', 'PENDING'] },
        attempts: { lt: MAX_ATTEMPTS },
      },
      take: 50,
      orderBy: { createdAt: 'asc' },
    }),
  );
  const now = Date.now();
  for (const n of rows) {
    // 1, 2, 4, 8 minutes between attempts.
    const wait = n.attempts === 0 ? 60_000 : 2 ** (n.attempts - 1) * 60_000;
    if (now - n.createdAt.getTime() < wait) continue;
    await deliverOne(n);
  }
}

// ---------------------------------------------------------------------------
// The signed-in person's own notifications
// ---------------------------------------------------------------------------

export interface NotificationDto {
  id: string;
  eventType: string;
  payload: NotificationPayload;
  createdAt: string;
  read: boolean;
}

const toDto = (n: NotificationRow): NotificationDto => ({
  id: n.id,
  eventType: n.eventType,
  payload: n.payload as NotificationPayload,
  createdAt: n.createdAt.toISOString(),
  read: n.readAt !== null,
});

export function listMine(
  auth: AuthContext,
  q: { unread?: string; cursor?: string; limit: number },
) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.notification.findMany({
      where: {
        tenantId: auth.tenantId,
        userId: auth.userId,
        channel: 'IN_APP',
        ...(q.unread === 'true' ? { readAt: null } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: decodeCursor(q.cursor)! }, skip: 1 } : {}),
    });
    const page = toCursorPage(rows, q.limit);
    return { ...page, items: page.items.map(toDto) };
  });
}

export function unreadCount(auth: AuthContext) {
  return withTenant(auth.tenantId, (tx) =>
    tx.notification.count({
      where: { tenantId: auth.tenantId, userId: auth.userId, channel: 'IN_APP', readAt: null },
    }),
  );
}

export async function markRead(auth: AuthContext, id: string) {
  await withTenant(auth.tenantId, async (tx) => {
    const n = await tx.notification.findFirst({
      where: { id, userId: auth.userId, channel: 'IN_APP' },
    });
    if (!n) throw AppError.notFound('Notification');
    if (!n.readAt) {
      await tx.notification.update({ where: { id }, data: { readAt: new Date(), status: 'READ' } });
    }
  });
}

export async function markAllRead(auth: AuthContext) {
  const { count } = await withTenant(auth.tenantId, (tx) =>
    tx.notification.updateMany({
      where: { tenantId: auth.tenantId, userId: auth.userId, channel: 'IN_APP', readAt: null },
      data: { readAt: new Date(), status: 'READ' },
    }),
  );
  return { marked: count };
}

/** Every event and channel with whether it is on for this person (their choice, else the default). */
export async function preferences(auth: AuthContext) {
  const saved = await withTenant(auth.tenantId, (tx) =>
    tx.notificationPreference.findMany({ where: { tenantId: auth.tenantId, userId: auth.userId } }),
  );
  const choice = new Map(saved.map((p) => [`${p.eventType}:${p.channel}`, p.enabled]));
  return NOTIFICATION_EVENT_KEYS.map((eventType) => ({
    eventType,
    recipients: NOTIFICATION_EVENTS[eventType].recipients,
    channels: NOTIFICATION_CHANNELS.map((channel) => ({
      channel,
      enabled:
        choice.get(`${eventType}:${channel}`) ??
        (NOTIFICATION_EVENTS[eventType].defaults as readonly string[]).includes(channel),
    })),
  }));
}

export async function savePreferences(auth: AuthContext, input: NotificationPreferencesInput) {
  await withTenant(auth.tenantId, async (tx) => {
    for (const p of input.preferences) {
      await tx.notificationPreference.upsert({
        where: {
          tenantId_userId_eventType_channel: {
            tenantId: auth.tenantId,
            userId: auth.userId,
            eventType: p.eventType,
            channel: p.channel,
          },
        },
        update: { enabled: p.enabled },
        create: { tenantId: auth.tenantId, userId: auth.userId, ...p },
      });
    }
  });
  return preferences(auth);
}

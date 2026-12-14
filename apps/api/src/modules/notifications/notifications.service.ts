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
import { isPushServiceUrl, push as pusher, type PushMessage } from '../../adapters/push/provider';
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
  /** Where the alert leads when it is not about a job (an app path, e.g. /app/requests). */
  link?: string | null;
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
 * ready at once; emails and push alerts are returned to be sent after the
 * transaction commits. Push is only queued for people who switched alerts on
 * for at least one phone or browser.
 */
export async function queueNotifications(tx: TenantTx, n: NotifyInput): Promise<string[]> {
  const userIds = [...new Set(n.userIds)].filter((id) => id !== n.excludeUserId);
  if (userIds.length === 0) return [];

  const prefs = await tx.notificationPreference.findMany({
    where: { tenantId: n.tenantId, userId: { in: userIds }, eventType: n.eventType },
  });
  const choice = new Map(prefs.map((p) => [`${p.userId}:${p.channel}`, p.enabled]));
  const defaults: readonly NotificationChannel[] = NOTIFICATION_EVENTS[n.eventType].defaults;
  // push_subscriptions belongs to people, not companies: no tenant filter needed.
  const pushable = new Set(
    pusher.enabled
      ? (
          await tx.pushSubscription.findMany({
            where: { userId: { in: userIds } },
            select: { userId: true },
          })
        ).map((s) => s.userId)
      : [],
  );

  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const userId of userIds) {
    for (const channel of NOTIFICATION_CHANNELS) {
      const enabled = choice.get(`${userId}:${channel}`) ?? defaults.includes(channel);
      if (!enabled) continue;
      if (channel === 'PUSH' && !pushable.has(userId)) continue;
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
  return created.filter((c) => c.channel !== 'IN_APP').map((c) => c.id);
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
    case 'automation.notice':
      // actorName is the rule's name; reason is its message.
      return {
        subject: `${p.actorName ?? 'Automatic alert'}${job ? `: ${job}` : ''}`,
        text: `${p.reason ?? ''}\n\nOpen it: ${p.link ? env.APP_URL + p.link : appLink}`,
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

/** The push alert for an event: a short title and line, and the page to open. */
export function pushFor(eventType: string, p: NotificationPayload, company: string): PushMessage {
  const mail = emailFor(eventType, p, company);
  const firstLine = mail.text.split('\n').find((l) => l.trim()) ?? '';
  return {
    title: mail.subject.slice(0, 120),
    body: firstLine.slice(0, 200),
    // /go/job/:id opens the job in the staff app or the console, whichever the person uses.
    url: p.link ?? (p.jobId ? `/go/job/${p.jobId}` : '/go/notifications'),
    tag: p.jobId ? `job-${p.jobId}` : eventType,
  };
}

/**
 * Sends queued emails and push alerts. A failure is recorded on the notification
 * (status FAILED, the error and the attempt count) and retried later by
 * `retryFailedDeliveries`; it never fails the request that caused it.
 */
export async function deliverNotifications(tenantId: string, ids: readonly string[]) {
  if (ids.length === 0) return;
  try {
    // Notifications are under RLS: read them through their own company.
    const rows = await withTenant(tenantId, (tx) =>
      tx.notification.findMany({ where: { id: { in: [...ids] }, status: 'PENDING' } }),
    );
    for (const row of rows) await deliverOne(row);
  } catch (err) {
    // Never fail the change that caused the email; the sweep retries what is left.
    logger.error({ err: (err as Error).message, tenantId }, 'notifications not delivered');
  }
}

type NotificationRow = Prisma.NotificationGetPayload<object>;

async function deliverOne(n: NotificationRow) {
  if (n.channel === 'PUSH') return deliverPush(n);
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

/**
 * Sends one push alert to every phone and browser the person switched on.
 * Subscriptions the push service no longer knows are removed.
 */
async function deliverPush(n: NotificationRow) {
  const [subs, tenant] = await Promise.all([
    prisma.pushSubscription.findMany({ where: { userId: n.userId } }),
    prisma.tenant.findUnique({ where: { id: n.tenantId }, select: { name: true } }),
  ]);
  const message = pushFor(
    n.eventType,
    n.payload as NotificationPayload,
    tenant?.name ?? 'WorkProof',
  );
  let sent = 0;
  const errors: string[] = [];
  for (const sub of subs) {
    try {
      const result = await pusher.send(sub, message);
      if (result === 'gone') {
        await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
      } else {
        sent += 1;
        await prisma.pushSubscription.update({
          where: { id: sub.id },
          data: { lastUsedAt: new Date() },
        });
      }
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  const status = sent > 0 ? 'SENT' : errors.length > 0 ? 'FAILED' : 'SKIPPED';
  const error =
    status === 'SKIPPED' ? 'no devices' : errors.length ? errors.join('; ').slice(0, 500) : null;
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
    logger.warn({ notificationId: n.id, attempts: n.attempts + 1, error }, 'push alert failed');
  }
}

/**
 * Sends a test alert to the person's own devices, so they can check alerts work.
 * Returns how many devices it reached.
 */
export async function sendTestPush(auth: AuthContext) {
  const subs = await prisma.pushSubscription.findMany({ where: { userId: auth.userId } });
  let sent = 0;
  for (const sub of subs) {
    const result = await pusher
      .send(sub, {
        title: 'WorkProof alerts are on',
        body: 'You will get alerts like this one on this device.',
        url: '/go/notifications',
        tag: 'test',
      })
      .catch(() => 'failed' as const);
    if (result === 'sent') sent += 1;
    if (result === 'gone') await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
  }
  return { devices: subs.length, sent };
}

export function pushSettings(auth: AuthContext) {
  return prisma.pushSubscription.count({ where: { userId: auth.userId } }).then((devices) => ({
    enabled: pusher.enabled,
    publicKey: pusher.enabled ? (env.VAPID_PUBLIC_KEY ?? null) : null,
    devices,
  }));
}

/**
 * Saves this browser's subscription for the signed-in person. On a shared phone
 * the same address moves to whoever switched alerts on last.
 */
export async function subscribePush(
  auth: AuthContext,
  input: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent: string | undefined,
) {
  if (!pusher.enabled) {
    throw new AppError('CONFLICT', 'Phone alerts are not set up for this site yet.');
  }
  if (!isPushServiceUrl(input.endpoint)) {
    throw new AppError('VALIDATION_ERROR', 'This browser’s push address is not accepted.', [
      { field: 'endpoint', issue: 'not_a_push_service' },
    ]);
  }
  const data = {
    userId: auth.userId,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: userAgent?.slice(0, 300) ?? null,
  };
  await prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    update: data,
    create: { endpoint: input.endpoint, ...data },
  });
  return pushSettings(auth);
}

export async function unsubscribePush(auth: AuthContext, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: auth.userId } });
  return pushSettings(auth);
}

/** Run by the sweep: retries failed emails and alerts with a growing wait, up to five attempts. */
export async function retryFailedDeliveries(tenantId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.notification.findMany({
      where: {
        channel: { in: ['EMAIL', 'PUSH'] },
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

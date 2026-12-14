import { z } from 'zod';

/** F9 notifications (spec §17 event catalogue). */

export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL', 'PUSH'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * Events people can be notified about, who gets them and the default channels.
 * People can switch a channel off for themselves in their notification settings.
 * Push goes to the phones and browsers a person switched alerts on for (Web Push,
 * no provider account needed); people without one simply get no push. Customers are not users: they get emails
 * with secure links (approval requested, invoice issued, payment receipt).
 */
export const NOTIFICATION_EVENTS = {
  'job.assigned': { recipients: 'assignee', defaults: ['IN_APP', 'EMAIL', 'PUSH'] },
  'job.schedule_changed': {
    recipients: 'assignees and managers',
    defaults: ['IN_APP', 'PUSH'],
  },
  'job.overdue': { recipients: 'assignees and managers', defaults: ['IN_APP'] },
  'job.submitted': { recipients: 'supervisors and managers', defaults: ['IN_APP', 'EMAIL'] },
  'job.rework_required': { recipients: 'assignees and managers', defaults: ['IN_APP'] },
  'job.issue_reported': { recipients: 'supervisors and managers', defaults: ['IN_APP', 'EMAIL'] },
  'approval.requested': {
    recipients: 'supervisors (customers get a secure link)',
    defaults: ['IN_APP', 'EMAIL'],
  },
  'approval.clarification_requested': { recipients: 'managers', defaults: ['IN_APP', 'EMAIL'] },
  'payment.recorded': { recipients: 'finance', defaults: ['IN_APP'] },
  'integration.failed': { recipients: 'company admins', defaults: ['IN_APP', 'EMAIL'] },
  'automation.notice': { recipients: 'chosen by the rule', defaults: ['IN_APP', 'PUSH'] },
  'customer.request_received': {
    recipients: 'people who manage customers',
    defaults: ['IN_APP', 'EMAIL'],
  },
} as const satisfies Record<
  string,
  { recipients: string; defaults: readonly NotificationChannel[] }
>;

export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;
export const NOTIFICATION_EVENT_KEYS = Object.keys(NOTIFICATION_EVENTS) as NotificationEvent[];

export const notificationListQuery = z.object({
  unread: z.enum(['true', 'false']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const notificationPreferencesSchema = z.object({
  preferences: z
    .array(
      z.object({
        eventType: z.enum(NOTIFICATION_EVENT_KEYS as [NotificationEvent, ...NotificationEvent[]]),
        channel: z.enum(NOTIFICATION_CHANNELS),
        enabled: z.boolean(),
      }),
    )
    .min(1)
    .max(50),
});
export type NotificationPreferencesInput = z.infer<typeof notificationPreferencesSchema>;

/** A browser's Web Push subscription (PushSubscription.toJSON()). */
export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(1000)
    .refine((u) => u.startsWith('https://'), { message: 'Push address must use https' }),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().url().max(1000) });

import webpush from 'web-push';
import { env } from '../../config/env';
import { logger } from '../../common/logger';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushMessage {
  title: string;
  body: string;
  /** The page to open when the alert is tapped (same site only). */
  url: string;
  /** Alerts with the same tag replace each other on the device. */
  tag?: string;
}

/** "gone": the browser threw the subscription away; forget it. */
export type PushResult = 'sent' | 'gone';

/**
 * Vendor-neutral push port (spec §17 "push" channel). Uses the open Web Push
 * standard with the company's own VAPID keys, so no push provider account is
 * needed. Generate keys once with `npx web-push generate-vapid-keys`.
 */
export interface PushSender {
  readonly enabled: boolean;
  send(target: PushTarget, message: PushMessage): Promise<PushResult>;
}

/** Alerts "sent" in tests, newest last. */
export const sentPushes: { target: PushTarget; message: PushMessage }[] = [];

function createSender(): PushSender {
  switch (env.PUSH_TRANSPORT) {
    case 'memory':
      return {
        enabled: true,
        async send(target, message) {
          sentPushes.push({ target, message });
          return target.endpoint.includes('gone') ? 'gone' : 'sent';
        },
      };
    case 'webpush': {
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
        throw new Error('PUSH_TRANSPORT=webpush needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY');
      }
      webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
      return {
        enabled: true,
        async send(target, message) {
          try {
            await webpush.sendNotification(
              { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
              JSON.stringify(message),
              { TTL: 24 * 60 * 60, timeout: 10_000 },
            );
            return 'sent';
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode;
            // 404/410: the subscription no longer exists at the push service.
            if (status === 404 || status === 410) return 'gone';
            throw err;
          }
        },
      };
    }
    case 'log':
      return {
        // No keys configured: alerts are only logged and the app does not offer them.
        enabled: false,
        async send(_target, message) {
          logger.info({ title: message.title }, 'Push alert (not sent, PUSH_TRANSPORT=log)');
          return 'sent';
        },
      };
  }
}

export const push: PushSender = createSender();

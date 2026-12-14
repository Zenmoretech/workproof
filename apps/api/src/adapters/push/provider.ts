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
/**
 * The browser push services. A subscription is an address the server will call,
 * so only these hosts are accepted: anything else could point the server at an
 * internal address (server-side request forgery).
 */
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Android, Samsung Internet, Opera
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari (web.push.apple.com)
  'notify.windows.com', // Edge on Windows
];

export function isPushServiceUrl(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  const extra = (env.PUSH_EXTRA_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...PUSH_SERVICE_HOSTS, ...extra].some((d) => host === d || host.endsWith(`.${d}`));
}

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
          // Stored before the host check existed, or changed by hand: never called.
          if (!isPushServiceUrl(target.endpoint)) return 'gone';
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

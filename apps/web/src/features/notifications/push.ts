'use client';

import { api } from '@/lib/api-client';

/** Server settings for phone and browser alerts (spec §17 push channel). */
export interface PushSettings {
  enabled: boolean;
  publicKey: string | null;
  devices: number;
}

export type PushState = 'unsupported' | 'blocked' | 'on' | 'off';

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** VAPID public keys are URL-safe base64; the browser wants raw bytes. */
function keyBytes(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  // Registered on every page in production builds (ServiceWorkerRegister); none in development.
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) throw new Error('no service worker');
  return reg;
}

export async function currentPushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await (await registration()).pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

/** Asks the browser for permission, subscribes and tells the server. */
export async function turnPushOn(publicKey: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  const json = sub.toJSON();
  await api.post('/notifications/push/subscriptions', {
    endpoint: json.endpoint,
    keys: json.keys,
  });
  return 'on';
}

/** Stops alerts on this browser, here and on the server. */
export async function turnPushOff(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const sub = await (await registration()).pushManager.getSubscription();
  if (sub) {
    await api.send('DELETE', '/notifications/push/subscriptions', { endpoint: sub.endpoint });
    await sub.unsubscribe().catch(() => undefined);
  }
  return 'off';
}

/**
 * Called before signing out: a shared phone must not keep getting the last
 * person's alerts. Never blocks signing out.
 */
export async function forgetPushOnThisDevice() {
  if (!pushSupported()) return;
  await Promise.race([
    turnPushOff().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

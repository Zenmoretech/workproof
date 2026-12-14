/* WorkProof service worker (plan: apps/web/public/sw.js; spec §6.6).
 *
 * Phase 0 scope: make the app installable and give a friendly offline page.
 * - Hashed build assets (/_next/static) and icons: cache-first, they never change.
 * - Page navigations: always network. If offline, show the cached /offline page.
 *   Pages are NOT cached, so one user's data is never served to another user on a
 *   shared phone.
 * - API calls are never touched. F8 adds the IndexedDB offline queue (src/offline/)
 *   for job updates and evidence made while offline.
 * - Push alerts (spec §17): shows the alert the server sent, and opens its page
 *   (same site only) when tapped, reusing an open WorkProof window if there is one.
 *
 * Bump VERSION to drop old caches after changing this file.
 */
const VERSION = 'v2';
const STATIC_CACHE = `workproof-static-${VERSION}`;
const OFFLINE_URL = '/offline';
const PRECACHE = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('workproof-') && key !== STATIC_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached ?? Response.error()),
      ),
    );
    return;
  }

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'WorkProof', body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'WorkProof';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: typeof data.url === 'string' ? data.url : '/go/notifications' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Only paths on this site: an alert can never send someone elsewhere.
  const raw = (event.notification.data && event.notification.data.url) || '/go/notifications';
  const target = new URL(
    raw.startsWith('/') && !raw.startsWith('//') ? raw : '/go/notifications',
    self.location.origin,
  );
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        return open.focus().then((w) => (w && 'navigate' in w ? w.navigate(target.href) : null));
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

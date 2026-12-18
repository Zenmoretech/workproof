import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const isDev = process.env.NODE_ENV !== 'production';
// When APP_URL is not set: the site's main address on Vercel (no scheme) or Netlify (URL).
const appUrl =
  process.env.APP_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.URL) ??
  'http://localhost:3000';
const apiOrigin = new URL(process.env.API_URL ?? 'http://localhost:4000').origin;
const httpsOnly = appUrl.startsWith('https://');
/**
 * Evidence storage (F10): with the S3 driver, signed view and upload links point at
 * the bucket, so the browser must be allowed to load from and upload to it.
 */
const storageOrigin = process.env.STORAGE_PUBLIC_ORIGIN
  ? new URL(process.env.STORAGE_PUBLIC_ORIGIN).origin
  : '';
/** Error reports (spec §20) go from the browser straight to the Sentry-compatible service. */
const errorReportOrigin = (() => {
  try {
    return process.env.NEXT_PUBLIC_SENTRY_DSN
      ? new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin
      : '';
  } catch {
    return '';
  }
})();

/**
 * Content Security Policy (spec §19). Scripts and styles may only come from this
 * site; the page may only talk to itself and the API; nothing may frame it.
 * 'unsafe-inline' for scripts is needed by Next.js's inline bootstrap scripts;
 * moving to per-request nonces is tracked in docs/adr/0002.
 */
const cspFor = (formAction: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Evidence previews come through short-lived signed storage links.
    `img-src 'self' data: blob: ${storageOrigin}`.trim(),
    `media-src 'self' blob: ${storageOrigin}`.trim(),
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}${storageOrigin ? ` ${storageOrigin}` : ''}${errorReportOrigin ? ` ${errorReportOrigin}` : ''}${isDev ? ' ws:' : ''}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    `form-action ${formAction}`,
    "object-src 'none'",
    ...(httpsOnly ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
const csp = cspFor("'self'");
/** The invoice pay page posts its form to PayHere's payment page (spec F14 "Payments"). */
const payCsp = cspFor("'self' https://www.payhere.lk https://sandbox.payhere.lk");

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Camera for evidence capture and location for check-in (F8/F10), only for this site.
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), geolocation=(self), microphone=(), payment=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(httpsOnly
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@workproof/shared'],
  // Lint runs once from the repo root (`pnpm lint`), not again inside `next build`.
  eslint: { ignoreDuringBuilds: true },
  poweredByHeader: false,
  // The browser talks to the API through this site (/api/v1/...), so the session
  // cookie is first-party and the API's CSRF origin check sees this origin.
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Same headers; only the form target differs. Later entries win for the same header.
      { source: '/pay/:path*', headers: [{ key: 'Content-Security-Policy', value: payCsp }] },
      // The service worker must always be re-checked, or users keep an old version.
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);

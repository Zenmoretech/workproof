/**
 * The site's public address, used for search-engine files and link previews.
 * Same order as next.config.ts: APP_URL, then the Vercel or Netlify address.
 */
export function siteUrl(): string {
  const url =
    process.env.APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.URL) ??
    'http://localhost:3000';
  return url.replace(/\/+$/, '');
}

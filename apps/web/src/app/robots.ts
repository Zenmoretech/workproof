import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';

/** Search engines may read the public pages; signed-in areas and the API stay out. */
export default function robots(): MetadataRoute.Robots {
  const site = siteUrl();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/app', '/staff', '/portal', '/admin', '/api', '/approve', '/pay', '/go', '/a/'],
    },
    sitemap: `${site}/sitemap.xml`,
  };
}

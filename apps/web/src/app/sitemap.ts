import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';

/** The public pages a search engine should know about. */
export default function sitemap(): MetadataRoute.Sitemap {
  const site = siteUrl();
  return [
    { url: `${site}/`, changeFrequency: 'monthly', priority: 1 },
    { url: `${site}/register`, changeFrequency: 'yearly', priority: 0.8 },
    { url: `${site}/login`, changeFrequency: 'yearly', priority: 0.5 },
    { url: `${site}/help`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${site}/status`, changeFrequency: 'always', priority: 0.2 },
    { url: `${site}/legal/terms`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${site}/legal/privacy`, changeFrequency: 'yearly', priority: 0.3 },
  ];
}

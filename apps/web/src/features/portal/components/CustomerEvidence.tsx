import { useTranslations } from 'next-intl';
import type { PortalEvidence } from '../types';

/** Photos, videos and documents the company shared with the customer. */
export function CustomerEvidence({ evidence }: { evidence: PortalEvidence[] }) {
  const t = useTranslations('approve');
  if (evidence.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noEvidence')}</p>;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {evidence.map((e) => (
        <li key={e.id} className="overflow-hidden rounded-xl border bg-card shadow-card">
          {e.mediaType.startsWith('image/') ? (
            <img
              src={e.url}
              alt={e.caption ?? t('photo')}
              className="aspect-video w-full bg-muted object-cover"
            />
          ) : e.mediaType.startsWith('video/') ? (
            <video
              src={e.url}
              controls
              preload="metadata"
              className="aspect-video w-full bg-muted"
            />
          ) : (
            <a
              href={e.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block p-4 text-sm underline"
            >
              {t('openDocument')}
            </a>
          )}
          {e.caption && <p className="p-2 text-sm">{e.caption}</p>}
        </li>
      ))}
    </ul>
  );
}

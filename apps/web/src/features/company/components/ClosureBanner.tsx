import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { formatDate } from '@workproof/shared';

/**
 * Everyone in a company whose owner asked to close the account sees when it
 * closes; owners get a link to export the data or keep the account open.
 */
export async function ClosureBanner({
  closesAt,
  timeZone,
  isOwner,
}: {
  closesAt: string;
  timeZone: string;
  isOwner: boolean;
}) {
  const t = await getTranslations('settingsCompany.closure');
  const locale = await getLocale();
  const date = formatDate(closesAt, { locale, timeZone });
  return (
    <div
      role="status"
      data-testid="closure-banner"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm md:px-8"
    >
      <AlertTriangle aria-hidden className="size-4 shrink-0 text-destructive" />
      <span>{t('banner', { date })}</span>
      {isOwner && (
        <Link href="/app/settings/company" className="font-medium text-primary underline">
          {t('bannerLink')}
        </Link>
      )}
    </div>
  );
}

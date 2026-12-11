'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useHydrated } from '@/components/ui/form';

const OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'ta', label: 'தமிழ்' },
];

/** Stores the choice in the NEXT_LOCALE cookie read by src/i18n/request.ts. */
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations('common');
  const [switching, setSwitching] = useState(false);
  // A choice made before the page is ready would be lost, so wait until it is.
  const hydrated = useHydrated();

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">{t('language')}</span>
      <select
        value={locale}
        disabled={switching || !hydrated}
        onChange={(e) => {
          document.cookie = `NEXT_LOCALE=${e.target.value}; path=/; max-age=31536000; samesite=lax`;
          // Reload the whole page so every word, date and number is redrawn in the
          // new language (a partial redraw could arrive late on a busy server).
          setSwitching(true);
          window.location.reload();
        }}
        className="h-9 rounded-xl border border-input bg-card px-2 text-sm"
      >
        {OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

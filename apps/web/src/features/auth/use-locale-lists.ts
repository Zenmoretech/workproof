'use client';

import { useMemo } from 'react';
import { useHydrated } from '@/components/ui/form';
import { countryOptions, currencyOptions, timeZoneOptions } from './locale-options';

/**
 * Country, time zone and currency lists come from the browser's language data,
 * which differs from the server's (other entries, other names). So the server and
 * the browser's first render show only the current choices, and the full lists
 * follow once the page is ready. Forms stay disabled until then, so nothing is lost.
 */
export function useLocaleLists(
  locale: string,
  current: { country?: string; timeZone?: string; currency?: string },
) {
  const hydrated = useHydrated();
  const { country, timeZone, currency } = current;
  return useMemo(() => {
    if (hydrated) {
      return {
        countries: countryOptions(locale),
        zones: timeZoneOptions(),
        currencies: currencyOptions(locale),
      };
    }
    return {
      countries: country ? [{ code: country, name: country }] : [],
      zones: timeZone ? [timeZone] : [],
      currencies: currency ? [{ code: currency, name: currency }] : [],
    };
  }, [hydrated, locale, country, timeZone, currency]);
}

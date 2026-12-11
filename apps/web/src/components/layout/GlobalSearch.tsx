import { Search } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/**
 * Global search for jobs, customers and invoices (spec §5). A plain GET form, so it
 * works before JavaScript loads. Results are scoped to the tenant and the viewer's
 * permissions by the search page and the API.
 */
export async function GlobalSearch({ action }: { action: string }) {
  const t = await getTranslations('search');

  return (
    <>
      <form action={action} role="search" className="hidden max-w-md flex-1 md:block">
        <label htmlFor="global-search" className="sr-only">
          {t('label')}
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            id="global-search"
            name="q"
            type="search"
            autoComplete="off"
            placeholder={t('placeholder')}
            className="h-11 w-full rounded-full border border-transparent bg-muted pl-10 pr-4 text-sm outline-none transition-colors placeholder:text-muted-foreground hover:border-border focus-visible:border-primary/40 focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </div>
      </form>
      <Link
        href={action}
        aria-label={t('label')}
        className="grid size-touch place-items-center rounded-md text-muted-foreground hover:bg-muted md:hidden"
      >
        <Search aria-hidden className="size-5" />
      </Link>
    </>
  );
}

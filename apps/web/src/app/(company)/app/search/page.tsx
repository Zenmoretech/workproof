import { Search } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { canAccess, type AccessRule } from '@workproof/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import type { CustomerSummary } from '@/features/customers/types';
import { serverGet } from '@/lib/server-api';
import { getViewerAccess } from '@/lib/viewer';

/** Search scopes (spec §5). Each is shown only if the viewer may read that record type. */
const SCOPES = [
  { key: 'jobs', rule: { permission: ['job.read', 'job.read_assigned'] } },
  { key: 'customers', rule: { permission: 'customer.read' } },
  { key: 'invoices', rule: { permission: 'invoice.read', module: 'finance' } },
] as const satisfies readonly { key: string; rule: AccessRule }[];

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const t = await getTranslations('search');
  const tn = await getTranslations('nav');
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 100) ?? '';
  const access = await getViewerAccess('company');
  const scopes = SCOPES.filter((s) => canAccess(s.rule, access));

  // Results per scope. Customers search live (F3); jobs (F5) and invoices (F12) follow.
  const results: Partial<
    Record<(typeof SCOPES)[number]['key'], { href: string; label: string; hint?: string }[]>
  > = {};
  if (q && scopes.some((s) => s.key === 'customers')) {
    const found =
      (await serverGet<CustomerSummary[]>(`/customers?q=${encodeURIComponent(q)}&limit=10`)) ?? [];
    results.customers = found.map((c) => ({
      href: `/app/customers/${c.id}`,
      label: c.name,
      hint: c.primaryContact ?? c.email ?? undefined,
    }));
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title={t('title')} description={t('description')} />

      <form role="search" className="mb-6">
        <label htmlFor="search-page-q" className="sr-only">
          {t('label')}
        </label>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            id="search-page-q"
            name="q"
            type="search"
            defaultValue={q}
            autoComplete="off"
            placeholder={t('placeholder')}
            className="h-touch w-full rounded-md border bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </form>

      {q === '' ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <div className="space-y-4">
          {scopes.map((s) => (
            <section
              key={s.key}
              aria-labelledby={`search-${s.key}`}
              className="rounded-xl border bg-card shadow-card p-4"
            >
              <h2 id={`search-${s.key}`} className="text-sm font-semibold">
                {tn(s.key)}
              </h2>
              {results[s.key]?.length ? (
                <ul className="mt-2 divide-y">
                  {results[s.key]!.map((r) => (
                    <li key={r.href}>
                      <Link href={r.href} className="block py-2 text-sm hover:underline">
                        <span className="font-medium">{r.label}</span>
                        {r.hint && <span className="text-muted-foreground"> · {r.hint}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">{t('noResults', { q })}</p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

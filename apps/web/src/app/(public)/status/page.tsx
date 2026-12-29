import { CheckCircle2, XCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PublicShell } from '@/features/public/components/PublicShell';
import { cn } from '@/lib/utils';

// Checked fresh on every visit (release checklist: status page).
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('systemStatus');
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: '/status' },
  };
}

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** Asks the API's health endpoint, giving up after a few seconds. */
async function checkApi(): Promise<{ ok: boolean; ms: number }> {
  const started = Date.now();
  try {
    const res = await fetch(`${API_URL}/api/v1/health`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json().catch(() => null)) as { data?: { status?: string } } | null;
    return { ok: res.ok && body?.data?.status === 'ok', ms: Date.now() - started };
  } catch {
    return { ok: false, ms: Date.now() - started };
  }
}

/** Public status page: whether the website and the API answer right now. */
export default async function StatusPage() {
  const t = await getTranslations('systemStatus');
  const api = await checkApi();
  const locale = await getLocale();
  const checkedAt = new Intl.DateTimeFormat(locale === 'ta' ? 'ta-LK' : 'en-LK', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Colombo',
  }).format(new Date());

  const rows = [
    { name: t('website'), ok: true, body: t('websiteBody') },
    {
      name: t('service'),
      ok: api.ok,
      body: api.ok ? t('okBody', { ms: api.ms }) : t('downBody'),
    },
  ];
  const allOk = rows.every((r) => r.ok);

  return (
    <PublicShell>
      <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>

      <p
        role="status"
        className={cn(
          'mt-6 flex items-center gap-3 rounded-xl px-5 py-4 font-semibold ring-1',
          allOk
            ? 'bg-success/10 text-success ring-success/30'
            : 'bg-destructive/10 text-destructive ring-destructive/30',
        )}
      >
        {allOk ? (
          <CheckCircle2 aria-hidden className="size-6 shrink-0" />
        ) : (
          <XCircle aria-hidden className="size-6 shrink-0" />
        )}
        {allOk ? t('allOk') : t('someDown')}
      </p>

      <ul className="mt-6 divide-y rounded-xl border bg-card">
        {rows.map((r) => (
          <li key={r.name} className="flex items-start gap-3 px-5 py-4">
            {r.ok ? (
              <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
            ) : (
              <XCircle aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" />
            )}
            <div>
              <p className="font-medium">
                {r.name}: <span>{r.ok ? t('ok') : t('down')}</span>
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">{r.body}</p>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-sm text-muted-foreground">{t('checkedAt', { time: checkedAt })}</p>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {/* A plain link, so the browser loads the page again and the server checks again. */}
        <a
          href="/status"
          className="inline-flex h-touch items-center rounded-lg border px-4 text-sm font-semibold hover:bg-muted"
        >
          {t('refresh')}
        </a>
        <Link href="/help" className="text-sm text-primary hover:underline">
          {t('help')}
        </Link>
      </div>
    </PublicShell>
  );
}

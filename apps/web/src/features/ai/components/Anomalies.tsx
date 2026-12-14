'use client';

import { Eye } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';

interface Item {
  kind: string;
  ref: string;
  href: string;
  title: string;
  facts: Record<string, number | string>;
}

/** Anomaly alerts (spec §16: a person investigates; never an accusation). */
export function Anomalies({ from, to }: { from: string; to: string }) {
  const t = useTranslations('ai.anomalies');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);

  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
      aria-labelledby="anomalies-heading"
    >
      <h2 id="anomalies-heading" className="flex items-center gap-2 text-base font-semibold">
        <Eye aria-hidden className="size-4" />
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('hint')}</p>
      <Button
        variant="outline"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await api.get<{ items: Item[] }>(
              `/ai/anomalies?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
            );
            setItems(r.items);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : t('error'));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('look')}
      </Button>
      {error && <Alert tone="info" title={error} />}
      {items &&
        (items.length === 0 ? (
          <p className="text-sm" data-testid="anomalies-none">
            {t('none')}
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {items.map((i) => (
              <li key={`${i.kind}-${i.ref}`}>
                <Link
                  href={i.href}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {i.ref} {i.title}
                </Link>
                <span className="block text-muted-foreground">
                  {t(`kind.${i.kind}`, i.facts as Record<string, number>)}
                </span>
              </li>
            ))}
          </ul>
        ))}
      <p className="text-xs text-muted-foreground">{t('notice')}</p>
    </section>
  );
}

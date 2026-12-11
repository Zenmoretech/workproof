import { CheckCircle2, Circle } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { Onboarding } from '../types';

/** Guided setup (spec §6.1). Each step says Done / To do in words, not only by colour. */
export async function OnboardingChecklist({
  data,
  compact = false,
}: {
  data: Onboarding;
  compact?: boolean;
}) {
  const t = await getTranslations('onboarding');
  const pct = Math.round((data.completed / data.total) * 100);

  return (
    <section
      aria-labelledby="onboarding-heading"
      className="rounded-xl border bg-card shadow-card p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="onboarding-heading" className="text-base font-semibold">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('progress', { done: data.completed, total: data.total })}
        </p>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={t('title')}
        aria-valuemin={0}
        aria-valuemax={data.total}
        aria-valuenow={data.completed}
      >
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      {!compact && (
        <ol className="mt-4 divide-y">
          {data.steps.map((s) => (
            <li key={s.key} className="flex items-center gap-3 py-3">
              {s.done ? (
                <CheckCircle2 aria-hidden className="size-5 shrink-0 text-success" />
              ) : (
                <Circle aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={
                    s.done ? 'text-sm text-muted-foreground line-through' : 'text-sm font-medium'
                  }
                >
                  {t(`steps.${s.key}`)}
                </p>
                <p className="text-xs text-muted-foreground">{s.done ? t('done') : t('todo')}</p>
              </div>
              {!s.done && (
                <Link href={s.href} className="text-sm font-medium text-primary hover:underline">
                  {t('start')}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
      {compact && data.completed < data.total && (
        <Link
          href="/app/onboarding"
          className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
        >
          {t('continue')}
        </Link>
      )}
    </section>
  );
}

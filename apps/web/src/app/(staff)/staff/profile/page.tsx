import { LifeBuoy } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { NotificationSettings } from '@/features/notifications/pages';
import { requireSession } from '@/lib/require-session';

export const metadata: Metadata = { title: 'Profile' };

/** Staff profile: who is signed in, and their notification settings (spec F8, F9). */
export default async function StaffProfilePage() {
  const me = await requireSession();
  const t = await getTranslations('staff');
  const tp = await getTranslations('publicPages');
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t('profile')}</h1>
      <dl className="grid gap-2 rounded-xl border bg-card shadow-card p-4 text-sm">
        <div>
          <dt className="text-muted-foreground">{t('name')}</dt>
          <dd className="font-medium">{me.user.name}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('email')}</dt>
          <dd className="font-medium">{me.user.email}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('company')}</dt>
          <dd className="font-medium">
            {me.activeTenant.name} · {me.membership?.role.name}
          </dd>
        </div>
      </dl>
      <NotificationSettings />
      <Link
        href="/help#staff"
        className="inline-flex h-touch items-center gap-2 rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted"
      >
        <LifeBuoy aria-hidden className="size-4" />
        {tp('help')}
      </Link>
    </div>
  );
}

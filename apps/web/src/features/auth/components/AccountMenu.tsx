'use client';

import { CircleUser, LifeBuoy, LogOut, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/lib/api-client';
import { forgetPushOnThisDevice } from '@/features/notifications/push';
import { clearDevice, pendingChanges } from '@/offline/queue';

/** Account button in the top bar: who is signed in, account security, sign out. */
export function AccountMenu({
  name,
  email,
  company,
}: {
  name: string;
  email: string;
  company: string;
}) {
  const t = useTranslations('account');
  const tp = useTranslations('publicPages');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  async function signOut() {
    // Changes still waiting on this device would be lost: ask first (AC-12).
    const waiting = await pendingChanges();
    if (waiting > 0 && !window.confirm(t('unsentChanges', { count: waiting }))) return;
    // Stop this phone getting the next person's alerts, while still signed in.
    await forgetPushOnThisDevice();
    await api.post('/auth/logout').catch(() => undefined);
    // Nothing of this person's stays on a shared phone.
    await clearDevice();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t('menu')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="grid size-touch place-items-center rounded-md text-muted-foreground hover:bg-muted"
      >
        <CircleUser aria-hidden className="size-5" />
      </button>
      {open && (
        <div
          id={menuId}
          className="absolute right-0 top-full z-50 mt-1 w-64 rounded-xl border bg-background p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{company}</p>
          </div>
          <hr className="my-1" />
          <Link
            href="/app/account"
            onClick={() => setOpen(false)}
            className="flex h-touch items-center gap-2 rounded-md px-3 text-sm hover:bg-muted"
          >
            <ShieldCheck aria-hidden className="size-4" />
            {t('security')}
          </Link>
          <Link
            href="/help"
            onClick={() => setOpen(false)}
            className="flex h-touch items-center gap-2 rounded-md px-3 text-sm hover:bg-muted"
          >
            <LifeBuoy aria-hidden className="size-4" />
            {tp('help')}
          </Link>
          <button
            type="button"
            onClick={signOut}
            className="flex h-touch w-full items-center gap-2 rounded-md px-3 text-left text-sm hover:bg-muted"
          >
            <LogOut aria-hidden className="size-4" />
            {t('signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

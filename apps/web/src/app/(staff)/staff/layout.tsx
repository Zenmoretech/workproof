import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { SyncStatus } from '@/features/staff/components/SyncStatus';
import { requireSession } from '@/lib/require-session';

/** Staff PWA: mobile-first, bottom tabs on every screen size, offline and sync state (spec §10, AC-12). */
export default async function StaffLayout({ children }: { children: ReactNode }) {
  const me = await requireSession();
  return (
    <AppShell surface="staff">
      <div className="-mx-4 -mt-6 mb-4 md:-mx-10 md:-mt-8">
        <SyncStatus userId={me.user.id} />
      </div>
      <div className="mx-auto max-w-lg">{children}</div>
    </AppShell>
  );
}

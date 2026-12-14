import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { requirePortal } from '@/lib/require-session';

/** Customer portal (F11). Signed-in customers only: members go to their own app. */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  await requirePortal();
  return <AppShell surface="portal">{children}</AppShell>;
}

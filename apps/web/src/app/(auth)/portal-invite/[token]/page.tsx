import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AcceptInviteForm } from '@/features/auth/components/AcceptInviteForm';
import { AuthCard } from '@/features/auth/components/AuthCard';

export const metadata: Metadata = { title: 'Customer portal invitation', robots: { index: false } };

/** A customer accepts the company's invitation to its customer portal (F11). */
export default async function PortalInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const t = await getTranslations('auth.invite');
  const { token } = await params;
  return (
    <AuthCard title={t('portalTitle')}>
      <AcceptInviteForm token={token} kind="portal" />
    </AuthCard>
  );
}

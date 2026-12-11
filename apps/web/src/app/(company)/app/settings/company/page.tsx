import type { Metadata } from 'next';
import { CompanyForm } from '@/features/company/components/CompanyForm';
import type { Company } from '@/features/company/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Company settings' };

export default async function CompanySettingsPage() {
  const me = await requireSession();
  const company = await serverGet<Company>('/company');
  if (!company) return null;
  return (
    <section className="max-w-3xl rounded-2xl border bg-card p-5 shadow-card sm:p-6">
      <CompanyForm
        company={company}
        canEdit={me.membership?.permissions.includes('company.update') ?? false}
      />
    </section>
  );
}

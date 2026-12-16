import type { Metadata } from 'next';
import { CompanyDataAndClosure } from '@/features/company/components/CompanyDataAndClosure';
import { CompanyForm } from '@/features/company/components/CompanyForm';
import type { ClosureStatus, Company } from '@/features/company/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Company settings' };

export default async function CompanySettingsPage() {
  const me = await requireSession();
  // Exporting everything and closing the account are for owners only.
  const isOwner = me.membership?.role.key === 'owner';
  const [company, closure] = await Promise.all([
    serverGet<Company>('/company'),
    isOwner ? serverGet<ClosureStatus>('/company/closure') : Promise.resolve(null),
  ]);
  if (!company) return null;
  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-2xl border bg-card p-5 shadow-card sm:p-6">
        <CompanyForm
          company={company}
          canEdit={me.membership?.permissions.includes('company.update') ?? false}
        />
      </section>
      {closure && (
        <section className="rounded-2xl border bg-card p-5 shadow-card sm:p-6">
          <CompanyDataAndClosure
            closure={closure}
            companyName={company.name}
            timeZone={company.timezone}
          />
        </section>
      )}
    </div>
  );
}

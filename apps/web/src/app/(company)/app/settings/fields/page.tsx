import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CustomFieldsManager } from '@/features/custom-fields/components/CustomFieldsManager';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Extra fields' };

/** Settings > Extra fields (spec §9 custom fields on jobs and customers). */
export default async function CustomFieldsPage() {
  const me = await requireSession();
  const t = await getTranslations('customFields');
  const canManage = me.membership?.permissions.includes('company.update') ?? false;
  const fields = (await serverGet<CustomFieldDef[]>('/custom-fields?includeArchived=true')) ?? [];
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('pageDescription')}</p>
      </div>
      <CustomFieldsManager fields={fields} canManage={canManage} />
    </div>
  );
}

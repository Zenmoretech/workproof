import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AutomationRules } from '@/features/automation/components/AutomationRules';
import type { AutomationRule } from '@/features/automation/types';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import type { Member, Role } from '@/features/team/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Automation' };

/** Settings > Automation (spec §17 workflow automation rules, Release 1.2). */
export default async function AutomationPage() {
  const me = await requireSession();
  const t = await getTranslations('automation');
  const canManage = me.membership?.permissions.includes('company.update') ?? false;
  if (!canManage) {
    return <p className="text-sm text-muted-foreground">{t('notAllowed')}</p>;
  }
  const [rules, roles, members, fields] = await Promise.all([
    serverGet<AutomationRule[]>('/automations'),
    serverGet<Role[]>('/roles').then((x) => x ?? []),
    serverGet<Member[]>('/users?status=ACTIVE&limit=100').then((x) => x ?? []),
    serverGet<CustomFieldDef[]>('/custom-fields').then((x) => x ?? []),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('pageDescription')}</p>
      </div>
      {rules === null ? (
        <p className="text-sm text-muted-foreground">{t('notInPlan')}</p>
      ) : (
        <AutomationRules
          rules={rules}
          roles={roles.map((r) => ({ id: r.id, name: r.name }))}
          people={members.map((m) => ({ id: m.id, name: m.name }))}
          customFields={fields}
        />
      )}
    </div>
  );
}

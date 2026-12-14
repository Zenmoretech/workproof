import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import {
  IntegrationsManager,
  type IntegrationView,
} from '@/features/integrations/components/IntegrationsManager';
import { AiFeatureSettings } from '@/features/ai/components/AiFeatureSettings';
import type { AiSettings } from '@/features/ai/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Integrations' };

/** Settings > Integrations (spec F14: /app/settings/integrations). */
export default async function IntegrationsPage() {
  const me = await requireSession();
  const t = await getTranslations('integrations');
  const [items, ai] = await Promise.all([
    serverGet<IntegrationView[]>('/integrations').then((x) => x ?? []),
    serverGet<AiSettings>('/ai/settings'),
  ]);
  const canManage = (me.membership?.permissions ?? []).includes('company.update');
  // The address providers call: this site, which forwards /api/v1 to the API.
  const site = process.env.APP_URL ?? 'http://localhost:3000';
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <IntegrationsManager
        items={items}
        webhookBase={`${site}/api/v1/integrations/webhooks`}
        tenantId={me.activeTenant.id}
      />
      <p className="text-xs text-muted-foreground">{t('webhookNote')}</p>
      {ai && <AiFeatureSettings initial={ai} canManage={canManage} />}
    </div>
  );
}

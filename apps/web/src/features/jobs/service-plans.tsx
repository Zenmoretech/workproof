import { getTranslations } from 'next-intl/server';

/** Mirror of the API's service plan DTO (apps/api recurring.service). */
export interface ServicePlan {
  id: string;
  title: string;
  instructions: string | null;
  customer: { id: string; name: string };
  site: { id: string; label: string; address: string } | null;
  jobType: { id: string; name: string } | null;
  tasks: string[];
  assignees: { id: string; name: string | null }[];
  frequency: 'WEEKLY' | 'MONTHLY';
  interval: number;
  weekdays: number[];
  dayOfMonth: number | null;
  startsOn: string;
  endsOn: string | null;
  startTime: string;
  durationMinutes: number;
  active: boolean;
  generatedUntil: string | null;
  nextVisits: string[];
  version: number;
}

/** "Every 2 weeks on Mon, Thu at 09:00" in words. */
export async function PlanRule({ plan }: { plan: ServicePlan }) {
  const t = await getTranslations('servicePlans');
  const days = plan.weekdays.map((d) => t(`weekdayShort.${d}`)).join(', ');
  return (
    <>
      {plan.frequency === 'WEEKLY'
        ? t('ruleWeekly', { n: plan.interval, days, time: plan.startTime })
        : t('ruleMonthly', { n: plan.interval, day: plan.dayOfMonth ?? 1, time: plan.startTime })}
    </>
  );
}

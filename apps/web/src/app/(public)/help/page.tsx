import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicShell } from '@/features/public/components/PublicShell';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('help');
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: '/help' },
  };
}

/** How many steps each section has, in the order shown (spec §24 Phase 4: help content). */
const SECTIONS = [
  { id: 'start', steps: 4 },
  { id: 'office', steps: 7 },
  { id: 'staff', steps: 5 },
  { id: 'customers', steps: 3 },
  { id: 'account', steps: 3 },
  { id: 'trouble', steps: 4 },
] as const;

/** Public help guides: one section per kind of person, open without signing in. */
export default async function HelpPage() {
  const t = await getTranslations('help');
  const tp = await getTranslations('publicPages');
  const nav = await getTranslations('nav');
  const jobs = await getTranslations('jobs');

  // Button and menu names come from the app's own labels, so the steps always
  // match what people see, in either language.
  const labels = {
    getStarted: (await getTranslations('home'))('getStarted'),
    team: nav('team'),
    invite: (await getTranslations('team'))('inviteButton'),
    settings: nav('settings'),
    jobTypes: (await getTranslations('settings'))('jobTypes'),
    checklists: (await getTranslations('settings'))('checklists'),
    customers: nav('customers'),
    newCustomer: (await getTranslations('customers'))('add'),
    newJob: (await getTranslations('common'))('newJob'),
    calendar: nav('calendar'),
    dispatch: nav('dispatch'),
    approve: jobs('move.approve'),
    rework: jobs('move.REWORK_REQUIRED'),
    sendApproval: jobs('move.AWAITING_APPROVAL'),
    invoices: nav('invoices'),
    newInvoice: (await getTranslations('finance'))('newInvoice'),
    issueInvoice: (await getTranslations('finance'))('invoice.issue'),
    reports: nav('reports'),
    myWork: nav('myWork'),
    accept: jobs('move.ACCEPTED'),
    start: jobs('move.start'),
    capture: (await getTranslations('staff'))('captureEvidence'),
    submit: jobs('next.submit'),
    support: nav('support'),
    forgot: (await getTranslations('auth'))('login.forgot'),
    mfa: (await getTranslations('account'))('mfa.title'),
    accountMenu: (await getTranslations('account'))('menu'),
    accountSecurity: (await getTranslations('account'))('security'),
    status: tp('status'),
  };

  return (
    <PublicShell>
      <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{t('lead')}</p>

      <nav aria-labelledby="help-contents" className="mt-8 rounded-xl border bg-card p-5">
        <h2 id="help-contents" className="text-sm font-semibold">
          {t('contents')}
        </h2>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="inline-flex min-h-touch items-center text-primary hover:underline"
              >
                {t(`sections.${s.id}.title`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-10 space-y-12">
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-6">
            <h2 id={`${s.id}-title`} className="text-xl font-semibold">
              {t(`sections.${s.id}.title`)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t(`sections.${s.id}.intro`)}</p>
            <ol className="mt-4 space-y-3">
              {Array.from({ length: s.steps }, (_, i) => (
                <li key={i} className="flex gap-3">
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">
                    {t(`sections.${s.id}.steps.s${i + 1}`, labels)}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </PublicShell>
  );
}

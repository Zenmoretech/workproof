/**
 * Plan modules (spec §5 navigation rules: show only modules enabled by the tenant's plan).
 * A tenant's plan lists which of these are switched on. `core` is always on.
 */
export const MODULES = {
  core: 'Overview, jobs, calendar, customers, team and settings',
  dispatch: 'Dispatch board',
  projects: 'Projects',
  evidence: 'Evidence library',
  approvals: 'Customer approvals',
  finance: 'Quotes, invoices, payments and expenses',
  reports: 'Reports',
  portal: 'Customer portal',
  automation: 'Workflow automation rules',
} as const;

export type ModuleKey = keyof typeof MODULES;

export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];

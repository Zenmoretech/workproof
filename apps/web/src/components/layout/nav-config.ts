import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Flag,
  FolderKanban,
  Gauge,
  Home,
  Inbox,
  Images,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Repeat,
  Receipt,
  ScrollText,
  Send,
  Settings,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canAccess, type AccessContext, type AccessRule } from '@workproof/shared';

export interface NavItem extends AccessRule {
  href: string;
  /** Key under the "nav" or "settings" namespace in messages/*.json. */
  labelKey: string;
  icon?: LucideIcon;
  /** Only active on an exact path match (surface roots like /staff). */
  exact?: boolean;
  /** Highlight for any path under this prefix instead of under `href`. */
  activePrefix?: string;
}

/** A labelled group of links in the sidebar (e.g. Finance). */
export interface NavGroup extends AccessRule {
  labelKey: string;
  icon?: LucideIcon;
  children: NavItem[];
}

export type NavEntry = NavItem | NavGroup;

export function isGroup(entry: NavEntry): entry is NavGroup {
  return 'children' in entry;
}

// ---------------------------------------------------------------------------
// Company console (spec §5): Overview, Jobs, Calendar, Dispatch, Customers, Team,
// Projects, Evidence, Approvals, Finance, Reports, Settings.
// ---------------------------------------------------------------------------

const C = {
  overview: { href: '/app/overview', labelKey: 'overview', icon: LayoutDashboard },
  jobs: {
    href: '/app/jobs',
    labelKey: 'jobs',
    icon: Briefcase,
    permission: ['job.read', 'job.read_assigned'],
  },
  calendar: {
    href: '/app/calendar',
    labelKey: 'calendar',
    icon: CalendarDays,
    permission: 'job.read',
  },
  dispatch: {
    href: '/app/dispatch',
    labelKey: 'dispatch',
    icon: Send,
    permission: 'job.assign',
    module: 'dispatch',
  },
  customers: {
    href: '/app/customers',
    labelKey: 'customers',
    icon: Building2,
    permission: 'customer.read',
  },
  customerRequests: {
    href: '/app/requests',
    labelKey: 'customerRequests',
    icon: Inbox,
    permission: 'customer.read',
    module: 'portal',
  },
  team: { href: '/app/team', labelKey: 'team', icon: Users, permission: 'user.read' },
  projects: {
    href: '/app/projects',
    labelKey: 'projects',
    icon: FolderKanban,
    permission: 'job.read',
    module: 'projects',
  },
  servicePlans: {
    href: '/app/service-plans',
    labelKey: 'servicePlans',
    icon: Repeat,
    permission: 'job.create',
  },
  evidence: {
    href: '/app/evidence',
    labelKey: 'evidence',
    icon: Images,
    permission: 'evidence.read',
    module: 'evidence',
  },
  approvals: {
    href: '/app/approvals',
    labelKey: 'approvals',
    icon: CheckCircle2,
    permission: ['approval.review', 'approval.request'],
    module: 'approvals',
  },
  quotes: { href: '/app/quotes', labelKey: 'quotes', icon: FileText, permission: 'quote.read' },
  invoices: {
    href: '/app/invoices',
    labelKey: 'invoices',
    icon: Receipt,
    permission: 'invoice.read',
  },
  payments: {
    href: '/app/payments',
    labelKey: 'payments',
    icon: CreditCard,
    permission: ['payment.record', 'invoice.read'],
  },
  expenses: {
    href: '/app/expenses',
    labelKey: 'expenses',
    icon: Wallet,
    permission: ['expense.create', 'expense.approve'],
  },
  reports: {
    href: '/app/reports',
    labelKey: 'reports',
    icon: BarChart3,
    permission: 'report.read',
    module: 'reports',
  },
  settings: {
    href: '/app/settings/company',
    labelKey: 'settings',
    icon: Settings,
    activePrefix: '/app/settings',
    permission: 'company.read',
  },
} satisfies Record<string, NavItem>;

export const COMPANY_NAV: NavEntry[] = [
  C.overview,
  C.jobs,
  C.calendar,
  C.dispatch,
  C.customers,
  C.customerRequests,
  C.team,
  C.projects,
  C.servicePlans,
  C.evidence,
  C.approvals,
  {
    labelKey: 'finance',
    icon: Wallet,
    module: 'finance',
    children: [C.quotes, C.invoices, C.payments, C.expenses],
  },
  C.reports,
  C.settings,
];

/** Company console on phones: the five most-used destinations as bottom tabs. */
export const COMPANY_MOBILE_NAV: NavItem[] = [
  C.overview,
  C.jobs,
  C.calendar,
  C.customers,
  C.settings,
];

// ---------------------------------------------------------------------------
// Staff PWA (spec §5): My Work, Calendar, Job Detail, Capture Evidence, Checklist,
// Time, Profile. Job detail and checklist open from a job, so they are not tabs.
// "Capture" sits in the tab bar so evidence upload is two taps from home:
// Capture tab -> pick the job.
// ---------------------------------------------------------------------------

export const STAFF_NAV: NavItem[] = [
  { href: '/staff', labelKey: 'myWork', icon: Home, exact: true },
  { href: '/staff/calendar', labelKey: 'calendar', icon: CalendarDays },
  { href: '/staff/capture', labelKey: 'capture', icon: Camera, permission: 'evidence.upload' },
  { href: '/staff/time', labelKey: 'time', icon: Clock },
  { href: '/staff/profile', labelKey: 'profile', icon: User },
];

// ---------------------------------------------------------------------------
// Customer portal (spec §5): Requests, My Jobs, Approvals, Documents, Invoices,
// Payments, Support.
// ---------------------------------------------------------------------------

export const PORTAL_NAV: NavItem[] = [
  { href: '/portal', labelKey: 'portalHome', icon: Home, exact: true },
  { href: '/portal/requests', labelKey: 'requests', icon: ListChecks },
  { href: '/portal/jobs', labelKey: 'myJobs', icon: Briefcase },
  { href: '/portal/approvals', labelKey: 'approvals', icon: CheckCircle2 },
  { href: '/portal/documents', labelKey: 'documents', icon: FileText },
  { href: '/portal/invoices', labelKey: 'invoices', icon: Receipt },
  { href: '/portal/payments', labelKey: 'payments', icon: CreditCard },
  { href: '/portal/support', labelKey: 'support', icon: LifeBuoy },
];

// ---------------------------------------------------------------------------
// Super Admin (spec §5): Overview, Tenants, Plans, Billing, Feature Flags, Support,
// Usage, Audit, Settings.
// ---------------------------------------------------------------------------

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin', labelKey: 'adminOverview', icon: Gauge, exact: true },
  { href: '/admin/tenants', labelKey: 'tenants', icon: Building2 },
  { href: '/admin/plans', labelKey: 'plans', icon: FileText, permission: 'plan.manage' },
  { href: '/admin/billing', labelKey: 'billing', icon: CreditCard, permission: 'plan.manage' },
  { href: '/admin/feature-flags', labelKey: 'featureFlags', icon: Flag, permission: 'plan.manage' },
  { href: '/admin/support', labelKey: 'support', icon: LifeBuoy },
  { href: '/admin/usage', labelKey: 'usage', icon: BarChart3 },
  { href: '/admin/audit', labelKey: 'audit', icon: ScrollText, permission: 'platform.audit.read' },
  { href: '/admin/settings', labelKey: 'settings', icon: Settings },
];

/** Settings sub-navigation (labels in the "settings" namespace). */
export const SETTINGS_NAV: NavItem[] = [
  { href: '/app/settings/company', labelKey: 'company', permission: 'company.read' },
  { href: '/app/settings/branches', labelKey: 'branches', permission: 'branch.manage' },
  { href: '/app/settings/users', labelKey: 'users', permission: 'user.read' },
  { href: '/app/settings/roles', labelKey: 'roles', permission: 'role.read' },
  { href: '/app/settings/activity', labelKey: 'activity', permission: 'audit.read' },
  { href: '/app/settings/job-types', labelKey: 'jobTypes', permission: 'checklist.manage' },
  { href: '/app/settings/checklists', labelKey: 'checklists', permission: 'checklist.manage' },
  { href: '/app/settings/fields', labelKey: 'fields', permission: 'company.update' },
  {
    href: '/app/settings/automations',
    labelKey: 'automations',
    permission: 'company.update',
    module: 'automation',
  },
  // Everyone chooses their own notifications.
  { href: '/app/settings/notifications', labelKey: 'notifications' },
  { href: '/app/settings/integrations', labelKey: 'integrations', permission: 'company.update' },
  { href: '/app/settings/subscription', labelKey: 'subscription', permission: 'company.update' },
];

/**
 * Navigation per surface. Layouts pass only the surface name to client components,
 * because icon components cannot cross the server -> client boundary as props.
 * `search` is where the global search box submits (company only: jobs, customers, invoices).
 */
export const SURFACES = {
  company: {
    side: COMPANY_NAV,
    mobile: COMPANY_MOBILE_NAV,
    home: '/app/overview',
    search: '/app/search',
  },
  staff: { side: null, mobile: STAFF_NAV, home: '/staff', search: null },
  portal: { side: PORTAL_NAV, mobile: PORTAL_NAV.slice(0, 5), home: '/portal', search: null },
  admin: { side: ADMIN_NAV, mobile: ADMIN_NAV.slice(0, 5), home: '/admin', search: null },
} as const satisfies Record<
  string,
  { side: NavEntry[] | null; mobile: NavItem[]; home: string; search: string | null }
>;

export type Surface = keyof typeof SURFACES;

/**
 * Drop entries the viewer may not see (plan module or permission missing).
 * A group is kept only while at least one of its links is visible.
 */
export function filterNav<T extends NavEntry>(entries: readonly T[], access: AccessContext): T[] {
  const out: T[] = [];
  for (const entry of entries) {
    if (!canAccess(entry, access)) continue;
    if (isGroup(entry)) {
      const children = entry.children.filter((c) => canAccess(c, access));
      if (children.length > 0) out.push({ ...entry, children });
    } else {
      out.push(entry);
    }
  }
  return out;
}

/** Active when the path equals the item's prefix or sits below it (or exactly, for `exact` items). */
export function isActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href;
  const prefix = item.activePrefix ?? item.href;
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

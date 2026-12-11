import { ACTIVITY_ENTITY_TYPES } from '@workproof/shared';

export interface ActivityFilters {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  action?: string;
  /** YYYY-MM-DD, a calendar day in the company's time zone. */
  from?: string;
  to?: string;
  cursor?: string;
}

/** Action groups offered in the filter (the part before the dot). */
export const ACTION_GROUPS = [
  'company',
  'branch',
  'user',
  'invitation',
  'role',
  'customer',
  'job',
  'evidence',
  'job_type',
  'checklist',
  'approval',
  'quote',
  'invoice',
  'payment',
  'expense',
  'integration',
  'project',
  'service_plan',
  'activity',
] as const;

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC instant of a wall-clock time on a day in a time zone (no library needed). */
export function zonedInstant(day: string, time: string, timeZone: string): Date {
  const guess = new Date(`${day}T${time}Z`);
  const inZone = new Date(guess.toLocaleString('en-US', { timeZone }));
  const inUtc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - (inZone.getTime() - inUtc.getTime()));
}

/** Only well-formed filters from the page's URL, turned into a safe /activity query string. */
export function cleanFilters(sp: Record<string, string | undefined>): ActivityFilters {
  const f: ActivityFilters = {};
  if (sp.entityType && (ACTIVITY_ENTITY_TYPES as readonly string[]).includes(sp.entityType)) {
    f.entityType = sp.entityType;
    if (sp.entityId && UUID.test(sp.entityId)) f.entityId = sp.entityId;
  }
  if (sp.actorId && UUID.test(sp.actorId)) f.actorId = sp.actorId;
  if (sp.action && (ACTION_GROUPS as readonly string[]).includes(sp.action)) f.action = sp.action;
  if (sp.from && DAY.test(sp.from)) f.from = sp.from;
  if (sp.to && DAY.test(sp.to)) f.to = sp.to;
  if (sp.cursor && /^[A-Za-z0-9_-]{1,200}$/.test(sp.cursor)) f.cursor = sp.cursor;
  return f;
}

export function activityApiQuery(f: ActivityFilters, timeZone: string) {
  const qs = new URLSearchParams({ limit: '50' });
  for (const k of ['entityType', 'entityId', 'actorId', 'cursor'] as const) {
    if (f[k]) qs.set(k, f[k]);
  }
  // The company was created as a "tenant" event: both belong to Company settings.
  if (f.action) qs.set('action', f.action === 'company' ? 'company,tenant' : f.action);
  if (f.from) qs.set('from', zonedInstant(f.from, '00:00:00', timeZone).toISOString());
  if (f.to) qs.set('to', zonedInstant(f.to, '23:59:59.999', timeZone).toISOString());
  return qs.toString();
}

/** The page URL for a set of filters (used by "Older entries" and "Show all"). */
export function activityPageHref(f: ActivityFilters) {
  const qs = new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''),
  );
  const s = qs.toString();
  return s ? `/app/settings/activity?${s}` : '/app/settings/activity';
}

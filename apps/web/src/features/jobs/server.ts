import 'server-only';
import { serverGet } from '@/lib/server-api';
import { addDays, todayIn, utcToZoned, zonedToUtc } from './time';
import type { ChecklistTemplate, Job, JobChecklist, JobComment, JobType, StaffLane } from './types';
import type { ActivityEvent } from '@/features/activity/types';
import type { CustomFieldDef } from '@/features/custom-fields/types';

/** Staff lanes for one day in the company's time zone (workload on that day). */
export function staffForDay(day: string, timeZone: string) {
  const from = zonedToUtc(day, '00:00:00', timeZone).toISOString();
  const to = zonedToUtc(addDays(day, 1), '00:00:00', timeZone).toISOString();
  return serverGet<StaffLane[]>(`/scheduling/staff?from=${from}&to=${to}`).then((s) => s ?? []);
}

/** Everything the create-job form needs. */
export interface FormProject {
  id: string;
  number: string;
  name: string;
  status: string;
  customer: { id: string };
}

export async function jobFormData(perms: string[], timeZone: string) {
  const [customers, jobTypes, checklists, staff, projects, customFields] = await Promise.all([
    serverGet<{ id: string; name: string }[]>('/customers?limit=100').then((c) => c ?? []),
    serverGet<JobType[]>('/job-types').then((x) => x ?? []),
    serverGet<ChecklistTemplate[]>('/checklists').then((x) => x ?? []),
    perms.includes('job.assign') ? staffForDay(todayIn(timeZone), timeZone) : Promise.resolve([]),
    // Open projects a new job can join (none when the plan has no projects module).
    perms.includes('job.read')
      ? serverGet<FormProject[]>('/projects?limit=100').then((x) =>
          (x ?? []).filter((p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED'),
        )
      : Promise.resolve([] as FormProject[]),
    serverGet<CustomFieldDef[]>('/custom-fields?entity=JOB').then((x) => x ?? []),
  ]);
  return { customers, jobTypes, checklists, staff, projects, customFields };
}

/** One job and what its page shows; null when the person may not see it. */
export async function jobPageData(id: string, perms: string[], timeZone: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const job = await serverGet<Job>(`/jobs/${id}`);
  if (!job) return null;
  const day = job.scheduledStart ? utcToZoned(job.scheduledStart, timeZone).day : todayIn(timeZone);
  const [events, comments, checklist, staff, customFields] = await Promise.all([
    serverGet<ActivityEvent[]>(`/jobs/${id}/activity?limit=15`).then((x) => x ?? []),
    serverGet<JobComment[]>(`/jobs/${id}/comments`).then((x) => x ?? []),
    serverGet<JobChecklist>(`/jobs/${id}/checklist`).then(
      (x) => x ?? { template: null, items: [] },
    ),
    perms.includes('job.assign') ? staffForDay(day, timeZone) : Promise.resolve([] as StaffLane[]),
    serverGet<CustomFieldDef[]>('/custom-fields?entity=JOB&includeArchived=true').then(
      (x) => x ?? [],
    ),
  ]);
  return { job, events, comments, checklist, staff, customFields };
}

import { prisma, withTenant } from '@workproof/db';
import { ACTIVE_JOB_STATUSES } from '@workproof/shared';
import { dayIn, dayStart, nextDay } from '../../common/dates';
import { AppError } from '../../common/errors/app-error';
import type { AuthContext } from '../../types/express';
import { loadJob } from '../jobs/jobs.service';
import { findConflicts } from '../scheduling/conflicts';
import { logAiRequest, requireFeature } from './ai.settings';

/**
 * Dispatch suggestion (spec §16: "Dispatcher chooses or overrides"). Simple rules
 * that run inside WorkProof; nothing is sent to an AI provider, and nobody is
 * assigned. Each suggestion shows the facts it is based on.
 */

const VERSION = 'dispatch-rules-v1';

/** Great-circle distance in km. */
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

export interface Facts {
  available: boolean;
  onLeave: boolean;
  clashes: string[];
  jobsThatDay: number;
  sameTypeDone: number;
  skillMatch: boolean;
  nearestKm: number | null;
}

/** Higher is better. Unavailable people always come last. */
export function score(f: Facts) {
  if (!f.available) return 0;
  let s = 100;
  s -= 12 * f.jobsThatDay;
  s += 3 * Math.min(f.sameTypeDone, 10);
  if (f.skillMatch) s += 10;
  if (f.nearestKm !== null) s -= Math.min(f.nearestKm, 40) / 2;
  return Math.max(1, Math.round(s));
}

export async function dispatchSuggestion(auth: AuthContext, jobId: string) {
  if (!auth.permissions.has('job.assign')) throw AppError.forbidden();
  await requireFeature(auth, 'dispatch');
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true },
  });
  const tz = tenant.timezone;

  const result = await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, jobId);
    const job = await tx.job.findUniqueOrThrow({
      where: { id: jobId },
      select: {
        id: true,
        branchId: true,
        jobTypeId: true,
        scheduledStart: true,
        scheduledEnd: true,
        jobType: { select: { name: true } },
        site: { select: { latitude: true, longitude: true } },
        assignments: { where: { assignmentStatus: { not: 'REMOVED' } }, select: { userId: true } },
      },
    });
    const members = await tx.membership.findMany({
      where: {
        tenantId: auth.tenantId,
        status: 'ACTIVE',
        role: { permissions: { some: { permission: { key: 'job.start' } } } },
        ...(job.branchId ? { OR: [{ branchId: null }, { branchId: job.branchId }] } : {}),
      },
      select: { userId: true, skills: true, user: { select: { name: true } } },
      take: 200,
    });
    const userIds = members.map((m) => m.userId);
    const scheduled = job.scheduledStart && job.scheduledEnd;
    const warnings = scheduled
      ? await findConflicts(tx, {
          userIds,
          start: job.scheduledStart!,
          end: job.scheduledEnd!,
          excludeJobId: job.id,
          timeZone: tz,
        })
      : { overlaps: [], onLeave: [], outsideHours: false };
    const day = scheduled ? dayIn(job.scheduledStart!, tz) : null;
    const sameDay = day
      ? await tx.jobAssignment.findMany({
          where: {
            userId: { in: userIds },
            assignmentStatus: { not: 'REMOVED' },
            job: {
              id: { not: job.id },
              status: { in: [...ACTIVE_JOB_STATUSES] },
              scheduledStart: { gte: dayStart(day, tz), lt: dayStart(nextDay(day), tz) },
            },
          },
          select: {
            userId: true,
            job: { select: { site: { select: { latitude: true, longitude: true } } } },
          },
        })
      : [];
    const since = new Date(Date.now() - 180 * 86_400_000);
    const experience = job.jobTypeId
      ? await tx.jobAssignment.groupBy({
          by: ['userId'],
          where: {
            userId: { in: userIds },
            assignmentStatus: { not: 'REMOVED' },
            job: { jobTypeId: job.jobTypeId, status: 'COMPLETED', completedAt: { gte: since } },
          },
          _count: { _all: true },
        })
      : [];
    return { job, members, warnings, sameDay, experience, day };
  });

  const { job, members, warnings, sameDay, experience, day } = result;
  const here =
    job.site?.latitude != null && job.site?.longitude != null
      ? { lat: Number(job.site.latitude), lng: Number(job.site.longitude) }
      : null;
  const typeName = job.jobType?.name.toLowerCase();
  const assigned = new Set(job.assignments.map((a) => a.userId));
  const suggestions = members.map((m) => {
    const clashes = warnings.overlaps.filter((o) => o.userId === m.userId).map((o) => o.jobNumber);
    const onLeave = warnings.onLeave.some((l) => l.userId === m.userId);
    const theirDay = sameDay.filter((a) => a.userId === m.userId);
    const distances = here
      ? theirDay
          .map((a) => a.job.site)
          .filter((s) => s?.latitude != null && s?.longitude != null)
          .map((s) => km(here, { lat: Number(s!.latitude), lng: Number(s!.longitude) }))
      : [];
    const facts: Facts = {
      available: !onLeave && clashes.length === 0,
      onLeave,
      clashes,
      jobsThatDay: theirDay.length,
      sameTypeDone: experience.find((e) => e.userId === m.userId)?._count._all ?? 0,
      skillMatch: !!typeName && m.skills.some((s) => s.toLowerCase() === typeName),
      nearestKm: distances.length ? Math.min(...distances) : null,
    };
    return {
      userId: m.userId,
      name: m.user.name,
      alreadyAssigned: assigned.has(m.userId),
      score: score(facts),
      facts,
    };
  });
  suggestions.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  await logAiRequest(auth, {
    feature: 'dispatch',
    promptVersion: VERSION,
    provider: 'workproof',
    model: 'rules',
    outcome: 'ok',
  });
  return {
    jobId: job.id,
    day,
    scheduled: !!day,
    suggestions: suggestions.slice(0, 8),
    basis: 'rules' as const,
    notice:
      'Suggested by simple rules: clashes, time off, how busy each person is that day, experience with this job type, and distance. You choose who goes.',
    promptVersion: VERSION,
  };
}

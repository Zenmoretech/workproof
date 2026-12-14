import type { TenantTx } from '@workproof/db';
import { DEFAULT_WORKING_HOURS, SCHEDULED_WORK_STATUSES, formatJobNumber } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';

export interface Overlap {
  userId: string;
  jobId: string;
  jobNumber: string;
  title: string;
  scheduledStart: string;
  scheduledEnd: string;
}

export interface ScheduleWarnings {
  /** Other work the same people already have in that window. */
  overlaps: Overlap[];
  /** Starts or ends outside working hours, on a day off, or runs past midnight. */
  outsideHours: boolean;
  /** People who have time off (leave) on those days. */
  onLeave: Leave[];
}

export interface Leave {
  userId: string;
  startsOn: string;
  endsOn: string;
  reason: string | null;
}

const WEEKDAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Day, weekday and minute of the day of an instant in a time zone. */
function local(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAY[parts.weekday as string] ?? 0,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Outside the company's working hours (spec §6.5 "warn about ... outside-hours scheduling"). */
export function isOutsideHours(
  start: Date,
  end: Date,
  timeZone: string,
  hours = DEFAULT_WORKING_HOURS,
) {
  const s = local(start, timeZone);
  // The last minute of the job, so a job ending exactly at closing time is fine.
  const e = local(new Date(end.getTime() - 60_000), timeZone);
  return (
    s.day !== e.day ||
    !hours.days.includes(s.weekday) ||
    s.minute < hours.startMinute ||
    e.minute + 1 > hours.endMinute
  );
}

/** Clashes for putting these people on [start, end). */
export async function findConflicts(
  tx: TenantTx,
  input: {
    userIds: readonly string[];
    start: Date;
    end: Date;
    excludeJobId?: string;
    timeZone: string;
  },
): Promise<ScheduleWarnings> {
  const clashes =
    input.userIds.length === 0
      ? []
      : await tx.jobAssignment.findMany({
          where: {
            userId: { in: [...input.userIds] },
            assignmentStatus: { not: 'REMOVED' },
            job: {
              ...(input.excludeJobId ? { id: { not: input.excludeJobId } } : {}),
              status: { in: [...SCHEDULED_WORK_STATUSES] },
              scheduledStart: { lt: input.end },
              scheduledEnd: { gt: input.start },
            },
          },
          include: {
            job: {
              select: {
                id: true,
                jobNumber: true,
                title: true,
                scheduledStart: true,
                scheduledEnd: true,
              },
            },
          },
          take: 50,
        });
  // Time off is in whole local days: any overlap with the job's days counts.
  const firstDay = local(input.start, input.timeZone).day;
  const lastDay = local(new Date(input.end.getTime() - 60_000), input.timeZone).day;
  const leave =
    input.userIds.length === 0
      ? []
      : await tx.timeOff.findMany({
          where: {
            userId: { in: [...input.userIds] },
            startsOn: { lte: new Date(`${lastDay}T00:00:00Z`) },
            endsOn: { gte: new Date(`${firstDay}T00:00:00Z`) },
          },
          orderBy: { startsOn: 'asc' },
          take: 50,
        });
  return {
    onLeave: leave.map((l) => ({
      userId: l.userId,
      startsOn: l.startsOn.toISOString().slice(0, 10),
      endsOn: l.endsOn.toISOString().slice(0, 10),
      reason: l.reason,
    })),
    overlaps: clashes.map((a) => ({
      userId: a.userId,
      jobId: a.job.id,
      jobNumber: formatJobNumber(a.job.jobNumber),
      title: a.job.title,
      scheduledStart: a.job.scheduledStart!.toISOString(),
      scheduledEnd: a.job.scheduledEnd!.toISOString(),
    })),
    outsideHours: isOutsideHours(input.start, input.end, input.timeZone),
  };
}

export const hasWarnings = (w: ScheduleWarnings) =>
  w.overlaps.length > 0 || w.outsideHours || w.onLeave.length > 0;

/**
 * Spec §6.5: warn, and let a manager go ahead with a reason. Without a reason the
 * change is refused with the clashes listed, so the app can show them and ask.
 */
export function assertNoUnexplainedConflicts(w: ScheduleWarnings, overrideReason?: string) {
  if (!hasWarnings(w) || overrideReason) return;
  throw new AppError(
    'CONFLICT',
    'This schedule clashes with other work, time off or working hours. Give a reason to go ahead anyway.',
    [
      ...w.overlaps.map((o) => ({
        field: 'userIds',
        issue: 'schedule_overlap',
        meta: { ...o },
      })),
      ...w.onLeave.map((l) => ({ field: 'userIds', issue: 'on_leave', meta: { ...l } })),
      ...(w.outsideHours ? [{ field: 'scheduledStart', issue: 'outside_hours' }] : []),
    ],
  );
}

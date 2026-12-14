import { Router, type Request, type Response } from 'express';
import { prisma, withTenant } from '@workproof/db';
import {
  ACTIVE_JOB_STATUSES,
  calendarQuery,
  scheduleCheckSchema,
  timeOffListQuery,
  timeOffSchema,
  type CalendarQuery,
  type TimeOffInput,
} from '@workproof/shared';
import { z } from 'zod';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { toJobSummaryDto, personIds } from '../jobs/jobs.mapper';
import { jobScope } from '../jobs/jobs.policy';
import * as jobsRepo from '../jobs/jobs.repository';
import { findConflicts } from './conflicts';

/**
 * /api/v1/scheduling (spec F7): the calendar, the dispatch board's staff lanes
 * with their workload, and a clash check before a move is confirmed.
 */
export const schedulingRouter = Router();
schedulingRouter.use(authenticate(), tenantContext);

const timeZoneOf = async (tenantId: string) =>
  (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }))
    ?.timezone ?? 'UTC';

/** Jobs scheduled in the window, plus unscheduled open jobs for the dispatcher to place. */
schedulingRouter.get(
  '/calendar',
  requirePermission('job.read'),
  validate({ query: calendarQuery }),
  async (req: Request, res: Response) => {
    const q = req.valid!.query as CalendarQuery;
    const auth = req.auth!;
    const { scheduled, unscheduled } = await withTenant(auth.tenantId, async (tx) => {
      const base = {
        AND: [
          jobScope(auth),
          { status: { in: [...ACTIVE_JOB_STATUSES, 'COMPLETED' as const] } },
          ...(q.branchId ? [{ branchId: q.branchId }] : []),
          ...(q.userId
            ? [
                {
                  assignments: {
                    some: { userId: q.userId, assignmentStatus: { not: 'REMOVED' as const } },
                  },
                },
              ]
            : []),
        ],
      };
      const [scheduled, unscheduled] = await Promise.all([
        jobsRepo.listJobs(
          tx,
          {
            AND: [
              base,
              { scheduledStart: { lt: new Date(q.to) } },
              { scheduledEnd: { gt: new Date(q.from) } },
            ],
          },
          500,
        ),
        jobsRepo.listJobs(tx, { AND: [base, { scheduledStart: null }, { status: 'DRAFT' }] }, 50),
      ]);
      return { scheduled, unscheduled };
    });
    const names = await jobsRepo.userNames(personIds([...scheduled, ...unscheduled]));
    const data = {
      jobs: scheduled.map((j) => toJobSummaryDto(j, names)),
      unscheduled: unscheduled.map((j) => toJobSummaryDto(j, names)),
    };
    return ok(req, res, data);
  },
);

/** Staff lanes: who can take field work, their branch, and how busy they are in the window. */
schedulingRouter.get(
  '/staff',
  requirePermission('job.read'),
  validate({ query: calendarQuery }),
  async (req: Request, res: Response) => {
    const q = req.valid!.query as CalendarQuery;
    const auth = req.auth!;
    // Inside the tenant scope: branches are under RLS, so the branch name only resolves here.
    const members = await withTenant(auth.tenantId, (tx) =>
      tx.membership.findMany({
        where: {
          tenantId: auth.tenantId,
          status: 'ACTIVE',
          role: { permissions: { some: { permission: { key: 'job.start' } } } },
          AND: [
            q.branchId ? { OR: [{ branchId: null }, { branchId: q.branchId }] } : {},
            auth.branchIds
              ? { OR: [{ branchId: null }, { branchId: { in: [...auth.branchIds] } }] }
              : {},
          ],
        },
        select: {
          userId: true,
          jobTitle: true,
          skills: true,
          branch: { select: { id: true, name: true } },
          role: { select: { key: true, name: true } },
          user: { select: { name: true } },
        },
        orderBy: { user: { name: 'asc' } },
      }),
    );
    // Skill filter (spec §6.5), case-insensitive.
    const wanted = q.skill?.toLowerCase();
    const lanes = wanted
      ? members.filter((m) => m.skills.some((s) => s.toLowerCase() === wanted))
      : members;
    const assignments = await withTenant(auth.tenantId, (tx) =>
      tx.jobAssignment.findMany({
        where: {
          userId: { in: lanes.map((m) => m.userId) },
          assignmentStatus: { not: 'REMOVED' },
          job: {
            status: { in: [...ACTIVE_JOB_STATUSES] },
            scheduledStart: { lt: new Date(q.to) },
            scheduledEnd: { gt: new Date(q.from) },
          },
        },
        select: { userId: true, job: { select: { scheduledStart: true, scheduledEnd: true } } },
      }),
    );
    const data = lanes.map((m) => {
      const mine = assignments.filter((a) => a.userId === m.userId);
      return {
        userId: m.userId,
        name: m.user.name,
        jobTitle: m.jobTitle,
        skills: m.skills,
        role: m.role,
        branch: m.branch,
        jobs: mine.length,
        scheduledMinutes: Math.round(
          mine.reduce(
            (sum, a) =>
              sum + (a.job.scheduledEnd!.getTime() - a.job.scheduledStart!.getTime()) / 60_000,
            0,
          ),
        ),
      };
    });
    return ok(req, res, data);
  },
);

/** Dry run before saving a move: clashes and out-of-hours, nothing changes. */
schedulingRouter.post(
  '/check',
  requirePermission('job.assign', 'job.update'),
  validate({ body: scheduleCheckSchema }),
  async (req: Request, res: Response) => {
    const b = req.valid!.body as {
      jobId?: string;
      userIds: string[];
      scheduledStart: string;
      scheduledEnd: string;
    };
    const auth = req.auth!;
    const timeZone = await timeZoneOf(auth.tenantId);
    const warnings = await withTenant(auth.tenantId, (tx) =>
      findConflicts(tx, {
        userIds: b.userIds,
        start: new Date(b.scheduledStart),
        end: new Date(b.scheduledEnd),
        excludeJobId: b.jobId,
        timeZone,
      }),
    );
    return ok(req, res, warnings);
  },
);

// ---------------------------------------------------------------------------
// Time off (spec §6.5 availability): leave and other days a member cannot work.
// Shown on the dispatch board and counted as a clash when scheduling.
// ---------------------------------------------------------------------------

const timeOffDto = (t: {
  id: string;
  userId: string;
  startsOn: Date;
  endsOn: Date;
  reason: string | null;
}) => ({
  id: t.id,
  userId: t.userId,
  startsOn: t.startsOn.toISOString().slice(0, 10),
  endsOn: t.endsOn.toISOString().slice(0, 10),
  reason: t.reason,
});

/** GET /scheduling/time-off?from&to&userId: time off overlapping the window. */
schedulingRouter.get(
  '/time-off',
  requirePermission('user.read', 'job.assign', 'job.read'),
  validate({ query: timeOffListQuery }),
  async (req: Request, res: Response) => {
    const q = req.valid!.query as { from?: string; to?: string; userId?: string };
    const auth = req.auth!;
    const rows = await withTenant(auth.tenantId, (tx) =>
      tx.timeOff.findMany({
        where: {
          ...(q.userId ? { userId: q.userId } : {}),
          ...(q.to ? { startsOn: { lte: new Date(`${q.to}T00:00:00Z`) } } : {}),
          ...(q.from ? { endsOn: { gte: new Date(`${q.from}T00:00:00Z`) } } : {}),
        },
        orderBy: { startsOn: 'asc' },
        take: 500,
      }),
    );
    return ok(req, res, rows.map(timeOffDto));
  },
);

schedulingRouter.post(
  '/time-off',
  requirePermission('user.update'),
  validate({ body: timeOffSchema }),
  async (req: Request, res: Response) => {
    const b = req.valid!.body as TimeOffInput;
    const auth = req.auth!;
    const member = await prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId: auth.tenantId, userId: b.userId } },
      select: { id: true },
    });
    if (!member) throw AppError.notFound('Team member');
    const row = await withTenant(auth.tenantId, async (tx) => {
      const t = await tx.timeOff.create({
        data: {
          tenantId: auth.tenantId,
          userId: b.userId,
          startsOn: new Date(`${b.startsOn}T00:00:00Z`),
          endsOn: new Date(`${b.endsOn}T00:00:00Z`),
          reason: b.reason ?? null,
          createdBy: auth.userId,
        },
      });
      await recordActivity(tx, {
        tenantId: auth.tenantId,
        actorId: auth.userId,
        entityType: 'user',
        entityId: b.userId,
        action: 'time_off.added',
        after: { startsOn: b.startsOn, endsOn: b.endsOn },
        requestId: String(req.id),
      });
      return t;
    });
    return created(req, res, timeOffDto(row));
  },
);

schedulingRouter.delete(
  '/time-off/:id',
  requirePermission('user.update'),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req: Request, res: Response) => {
    const auth = req.auth!;
    const { id } = req.valid!.params as { id: string };
    await withTenant(auth.tenantId, async (tx) => {
      const t = await tx.timeOff.findUnique({ where: { id } });
      if (!t) throw AppError.notFound('Time off');
      await tx.timeOff.delete({ where: { id } });
      await recordActivity(tx, {
        tenantId: auth.tenantId,
        actorId: auth.userId,
        entityType: 'user',
        entityId: t.userId,
        action: 'time_off.removed',
        before: { startsOn: timeOffDto(t).startsOn, endsOn: timeOffDto(t).endsOn },
        requestId: String(req.id),
      });
    });
    return ok(req, res, { deleted: true });
  },
);

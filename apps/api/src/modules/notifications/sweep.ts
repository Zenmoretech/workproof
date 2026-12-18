import { prisma, withTenant } from '@workproof/db';
import { SCHEDULED_WORK_STATUSES } from '@workproof/shared';
import { activeMembersWith } from '../../common/members';
import { taskFailed } from '../../common/error-reporting';
import { retryThumbnails } from '../evidence/thumbnails';
import { generateDue } from '../recurring/recurring.service';
import { retryEvents } from '../integrations/integrations.service';
import { retryAutomations } from '../automation/automation.engine';
import {
  deliverNotifications,
  queueNotifications,
  retryFailedDeliveries,
} from './notifications.service';

/**
 * Periodic work that is not caused by a request (spec §17):
 * - "Job overdue": scheduled work whose end time has passed without being
 *   submitted notifies its assignees and the managers, once per schedule;
 * - failed notification emails and provider events are retried with a growing wait.
 * Each company is handled inside its own tenant scope.
 */
export async function runSweeps(opts: { now?: Date; tenantIds?: string[] } = {}) {
  const now = opts.now ?? new Date();
  const tenants = await prisma.tenant.findMany({
    where: { status: 'ACTIVE', ...(opts.tenantIds ? { id: { in: opts.tenantIds } } : {}) },
    select: { id: true, locationRetentionDays: true, legalHoldAt: true },
  });
  for (const { id: tenantId, locationRetentionDays, legalHoldAt } of tenants) {
    try {
      const emails = await withTenant(tenantId, async (tx) => {
        const overdue = await tx.job.findMany({
          where: {
            status: { in: [...SCHEDULED_WORK_STATUSES] },
            scheduledEnd: { lt: now },
            overdueNotifiedAt: null,
          },
          include: { assignments: { where: { assignmentStatus: { not: 'REMOVED' } } } },
          take: 200,
        });
        const ids: string[] = [];
        for (const job of overdue) {
          // Claim the job first so two API instances never both send it.
          const { count } = await tx.job.updateMany({
            where: { id: job.id, overdueNotifiedAt: null },
            data: { overdueNotifiedAt: now },
          });
          if (count === 0) continue;
          const managers = await activeMembersWith(
            tenantId,
            ['job.assign', 'job.close'],
            job.branchId,
            tx,
          );
          ids.push(
            ...(await queueNotifications(tx, {
              tenantId,
              eventType: 'job.overdue',
              userIds: [...job.assignments.map((a) => a.userId), ...managers],
              payload: {
                jobId: job.id,
                jobNumber: job.jobNumber,
                title: job.title,
                scheduledStart: job.scheduledStart?.toISOString() ?? null,
              },
              dedupeKey: `job.overdue:${job.id}:${job.scheduledEnd?.toISOString()}`,
            })),
          );
        }
        return ids;
      });
      await deliverNotifications(tenantId, emails);
      await retryFailedDeliveries(tenantId);
      // Failed provider events (webhooks) get another go once their wait is over.
      await retryEvents(tenantId);
      // Failed automation runs get another go; old run history is cleared.
      await retryAutomations(tenantId, now);
      // Service plans: create visits up to two weeks ahead.
      await generateDue(tenantId, now);
      // Evidence thumbnails that were not made right after upload.
      await retryThumbnails(tenantId, now);
      // Precise locations are kept only for the company's retention period (spec §8),
      // unless the company is on legal hold.
      if (!legalHoldAt)
        await withTenant(tenantId, (tx) =>
          tx.evidenceFile.updateMany({
            where: {
              latitude: { not: null },
              createdAt: { lt: new Date(now.getTime() - locationRetentionDays * 86_400_000) },
            },
            data: { latitude: null, longitude: null, locationAccuracyM: null },
          }),
        );
    } catch (err) {
      taskFailed('notification-sweep', err, { tenantId }, 'notification sweep failed');
    }
  }
}

/** Runs the sweep every few minutes in the API process (not in tests). */
export function startSweeps(everyMs = 5 * 60_000) {
  const timer = setInterval(() => void runSweeps(), everyMs);
  timer.unref();
  return timer;
}

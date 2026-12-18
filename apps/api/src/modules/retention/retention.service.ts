import { prisma, withTenant } from '@workproof/db';
import { storage } from '../../adapters/storage/s3';
import { recordActivity } from '../../common/events/activity';
import { taskFailed } from '../../common/error-reporting';
import { logger } from '../../common/logger';
import { thumbnailKeyFor } from '../evidence/thumbnails';

/**
 * Data retention (docs/legal/retention-schedule.md, spec §7, §8, §23).
 *
 * Runs in the background with the other sweeps. Every rule is paused for a
 * company on legal hold (set by platform staff), so nothing of it is deleted
 * while a dispute or investigation needs it.
 */
export const RETENTION = {
  /** Deleted evidence: the stored file is removed this long after deletion. */
  deletedEvidenceDays: 30,
  /** Ended sign-ins and used or expired one-time links are removed after this. */
  expiredSecurityRowsDays: 30,
  /** Payment and message provider events (webhooks). */
  providerEventsDays: 90,
  /** Events the automation engine has already handled. */
  handledOutboxDays: 30,
  /** After the owner asks to close the account: time left to export. */
  exportWindowDays: 30,
  /** After the account is closed: when its data is deleted from the live system. */
  deleteAfterClosedDays: 60,
} as const;

const DAY = 86_400_000;
const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY);

/** When a closed company's data will be deleted. */
export const deletionDateFor = (closesAt: Date) =>
  new Date(closesAt.getTime() + RETENTION.deleteAfterClosedDays * DAY);

/** Whether the company is on legal hold (nothing may be deleted automatically). */
export async function onLegalHold(tenantId: string) {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { legalHoldAt: true },
  });
  return Boolean(t?.legalHoldAt);
}

// ---------------------------------------------------------------------------
// Per company
// ---------------------------------------------------------------------------

/**
 * Removes the stored file and preview of evidence deleted more than 30 days ago.
 * The evidence row (who uploaded it, who deleted it, when and why) is kept, and
 * the removal itself is written to the activity log.
 */
export async function purgeDeletedEvidence(tenantId: string, now = new Date()) {
  const due = await withTenant(tenantId, (tx) =>
    tx.evidenceFile.findMany({
      where: {
        deletedAt: { lt: daysBefore(now, RETENTION.deletedEvidenceDays) },
        filePurgedAt: null,
      },
      select: { id: true, jobId: true, objectKey: true, thumbnailKey: true },
      take: 200,
    }),
  );
  for (const e of due) {
    // Storage first: if the record update then fails, the next run deletes
    // nothing new (missing files are ignored) and marks it again.
    // The preview's usual key too, in case it was stored but never recorded.
    const keys = new Set([e.objectKey, thumbnailKeyFor(e.objectKey)]);
    if (e.thumbnailKey) keys.add(e.thumbnailKey);
    await storage.remove([...keys]);
    await withTenant(tenantId, async (tx) => {
      await tx.evidenceFile.update({
        where: { id: e.id },
        data: { filePurgedAt: now, thumbnailKey: null },
      });
      await recordActivity(tx, {
        tenantId,
        actorId: null,
        source: 'system',
        entityType: 'evidence',
        entityId: e.id,
        action: 'evidence.file_purged',
        metadata: { jobId: e.jobId, afterDays: RETENTION.deletedEvidenceDays },
      });
    });
  }
  return due.length;
}

/** Provider events that were handled (or given up on) more than 90 days ago. */
export async function clearOldProviderEvents(tenantId: string, now = new Date()) {
  const { count } = await withTenant(tenantId, (tx) =>
    tx.integrationEvent.deleteMany({
      where: {
        status: { in: ['PROCESSED', 'DEAD'] },
        receivedAt: { lt: daysBefore(now, RETENTION.providerEventsDays) },
      },
    }),
  );
  return count;
}

// ---------------------------------------------------------------------------
// Security rows that are no longer needed (not company data)
// ---------------------------------------------------------------------------

/**
 * Sign-ins that ended, and one-time links that were used or expired, more than
 * 30 days ago. They already stopped working; this only removes the rows.
 */
export async function clearExpiredSecurityRows(now = new Date()) {
  const cutoff = daysBefore(now, RETENTION.expiredSecurityRowsDays);
  const ended = { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] };
  const [sessions, tokens, invitations, approvalLinks, idempotency, outbox] =
    await prisma.$transaction([
      prisma.session.deleteMany({ where: ended }),
      prisma.userToken.deleteMany({
        where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] },
      }),
      prisma.invitation.deleteMany({
        where: {
          OR: [
            { acceptedAt: { lt: cutoff } },
            { revokedAt: { lt: cutoff } },
            { acceptedAt: null, expiresAt: { lt: cutoff } },
          ],
        },
      }),
      prisma.approvalLink.deleteMany({
        where: { OR: [{ usedAt: { lt: cutoff } }, { expiresAt: { lt: cutoff } }] },
      }),
      prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
      prisma.outboxEvent.deleteMany({
        where: { processedAt: { lt: daysBefore(now, RETENTION.handledOutboxDays) } },
      }),
    ]);
  return {
    sessions: sessions.count,
    tokens: tokens.count,
    invitations: invitations.count,
    approvalLinks: approvalLinks.count,
    idempotency: idempotency.count,
    outbox: outbox.count,
  };
}

// ---------------------------------------------------------------------------
// Closing and deleting company accounts
// ---------------------------------------------------------------------------

/**
 * Accounts whose 30-day export window has ended are closed: nobody can open
 * them any more, and everyone is signed out of them.
 */
export async function closeDueAccounts(now = new Date()) {
  const due = await prisma.tenant.findMany({
    where: { closesAt: { lte: now }, closedAt: null, closureRequestedAt: { not: null } },
    select: { id: true },
  });
  for (const { id } of due) {
    const { count } = await prisma.tenant.updateMany({
      where: { id, closedAt: null, closesAt: { lte: now } },
      data: { status: 'CLOSED', closedAt: now },
    });
    if (count === 0) continue; // cancelled meanwhile, or another instance did it
    await prisma.session.updateMany({
      where: { activeTenantId: id, revokedAt: null },
      data: { revokedAt: now },
    });
    await withTenant(id, (tx) =>
      recordActivity(tx, {
        tenantId: id,
        actorId: null,
        source: 'system',
        entityType: 'tenant',
        entityId: id,
        action: 'company.closed',
      }),
    );
    logger.info({ tenantId: id }, 'company account closed');
  }
  return due.length;
}

/**
 * Accounts closed for 60 days are deleted from the live system: all stored
 * files, then every record, by the database function workproof_purge_tenant
 * (it refuses anything not closed long enough or on legal hold). A record of
 * the deletion is kept in the platform audit log. Backups roll off on their
 * own schedule (see the privacy policy).
 */
export async function purgeClosedAccounts(now = new Date()) {
  const due = await prisma.tenant.findMany({
    where: {
      status: 'CLOSED',
      closedAt: { lte: daysBefore(now, RETENTION.deleteAfterClosedDays) },
      legalHoldAt: null,
    },
    select: { id: true, name: true, slug: true, closedAt: true },
  });
  let purged = 0;
  for (const t of due) {
    try {
      // Checked again just before anything goes: a hold may have been set meanwhile.
      if (await onLegalHold(t.id)) continue;
      const files = await storage.removePrefix(`tenants/${t.id}/`);
      const result = await prisma.$queryRaw<{ rows: number }[]>`
        SELECT workproof_purge_tenant(${t.id}::uuid) AS rows`;
      const rows = Number(result[0]?.rows ?? 0);
      await prisma.platformAuditEvent.create({
        data: {
          actorId: null,
          action: 'tenant.purged',
          tenantId: t.id,
          reason: 'Retention: account closed for 60 days',
          metadata: {
            name: t.name,
            slug: t.slug,
            closedAt: t.closedAt?.toISOString() ?? null,
            rows,
            files,
          },
        },
      });
      logger.info({ tenantId: t.id, rows }, 'closed company deleted');
      purged += 1;
    } catch (err) {
      taskFailed('company-deletion', err, { tenantId: t.id }, 'company deletion failed');
    }
  }
  return purged;
}

// ---------------------------------------------------------------------------
// The whole run
// ---------------------------------------------------------------------------

export async function runRetention(opts: { now?: Date; tenantIds?: string[] } = {}) {
  const now = opts.now ?? new Date();
  try {
    await clearExpiredSecurityRows(now);
  } catch (err) {
    taskFailed('security-row-cleanup', err, {}, 'security row clean-up failed');
  }

  const tenants = await prisma.tenant.findMany({
    where: {
      status: { in: ['ACTIVE', 'SUSPENDED'] },
      legalHoldAt: null,
      ...(opts.tenantIds ? { id: { in: opts.tenantIds } } : {}),
    },
    select: { id: true },
  });
  for (const { id } of tenants) {
    try {
      await purgeDeletedEvidence(id, now);
      await clearOldProviderEvents(id, now);
    } catch (err) {
      taskFailed('retention', err, { tenantId: id }, 'retention run failed');
    }
  }

  try {
    await closeDueAccounts(now);
    await purgeClosedAccounts(now);
  } catch (err) {
    taskFailed('account-closure', err, {}, 'account closure run failed');
  }
}

/** Runs the retention rules every hour in the API process (not in tests). */
export function startRetention(everyMs = 60 * 60_000) {
  const timer = setInterval(() => void runRetention(), everyMs);
  timer.unref();
  return timer;
}

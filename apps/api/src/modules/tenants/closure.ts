import { prisma } from '@workproof/db';
import type { CloseCompanyInput } from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { deletionDateFor, RETENTION } from '../retention/retention.service';

/**
 * Closing a company account (docs/legal/retention-schedule.md): the owner asks,
 * the account stays usable for 30 days so everything can be exported, then it
 * closes, and 60 days later its data is deleted from the live system.
 * The owner can change their mind until it closes.
 */

/** Only an owner may close the company, or export all of it. */
export function assertOwner(auth: AuthContext) {
  if (auth.roleKey !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only an owner of the company can do this.');
  }
}

export async function closureStatus(tenantId: string) {
  const t = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: {
      closureRequestedAt: true,
      closureRequestedBy: true,
      closesAt: true,
      legalHoldAt: true,
    },
  });
  const by = t.closureRequestedBy
    ? await prisma.user.findUnique({
        where: { id: t.closureRequestedBy },
        select: { name: true },
      })
    : null;
  return {
    requested: t.closureRequestedAt !== null,
    requestedAt: t.closureRequestedAt?.toISOString() ?? null,
    requestedBy: by?.name ?? null,
    closesAt: t.closesAt?.toISOString() ?? null,
    deleteAfter: t.closesAt ? deletionDateFor(t.closesAt).toISOString() : null,
    exportWindowDays: RETENTION.exportWindowDays,
    deleteAfterClosedDays: RETENTION.deleteAfterClosedDays,
    legalHold: t.legalHoldAt !== null,
  };
}

export async function requestClosure(
  auth: AuthContext,
  input: CloseCompanyInput,
  requestId: string,
) {
  assertOwner(auth);
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } });
  if (input.confirmName.trim().toLowerCase() !== t.name.trim().toLowerCase()) {
    throw new AppError('VALIDATION_ERROR', 'Type the company name exactly to confirm.', [
      { field: 'confirmName', issue: 'name_mismatch' },
    ]);
  }
  if (t.closureRequestedAt) {
    throw new AppError('CONFLICT', 'Closing this company account has already been requested.');
  }
  const now = new Date();
  const closesAt = new Date(now.getTime() + RETENTION.exportWindowDays * 86_400_000);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.tenant.updateMany({
      where: { id: auth.tenantId, closureRequestedAt: null },
      data: { closureRequestedAt: now, closureRequestedBy: auth.userId, closesAt },
    });
    if (count === 0) {
      throw new AppError('CONFLICT', 'Closing this company account has already been requested.');
    }
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${auth.tenantId}, true)`;
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'tenant',
      entityId: auth.tenantId,
      action: 'company.closure_requested',
      reason: input.reason ?? null,
      metadata: { closesAt: closesAt.toISOString() },
      requestId,
    });
  });
  return closureStatus(auth.tenantId);
}

export async function cancelClosure(auth: AuthContext, requestId: string) {
  assertOwner(auth);
  await prisma.$transaction(async (tx) => {
    // Only while the account is still open: after that, platform staff reopen it.
    const { count } = await tx.tenant.updateMany({
      where: { id: auth.tenantId, closureRequestedAt: { not: null }, closedAt: null },
      data: { closureRequestedAt: null, closureRequestedBy: null, closesAt: null },
    });
    if (count === 0) {
      throw new AppError('CONFLICT', 'Closing this company account was not requested.');
    }
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${auth.tenantId}, true)`;
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'tenant',
      entityId: auth.tenantId,
      action: 'company.closure_cancelled',
      requestId,
    });
  });
  return closureStatus(auth.tenantId);
}

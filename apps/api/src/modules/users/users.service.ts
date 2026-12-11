import { prisma, withTenant, type Prisma } from '@workproof/db';
import type { InviteUserInput, TimelineQuery, UpdateUserInput } from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { recordActivity } from '../../common/events/activity';
import { assertCanAddPerson } from '../../common/plan-limits';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import { logger } from '../../common/logger';
import { authorize } from '../../common/policy/authorize';
import { hashToken, newToken } from '../../common/security/tokens';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';
import * as auditLog from '../audit/audit.service';
import { rolePermissionKeys } from '../roles/roles.mapper';
import { OWNER_ROLE_KEY, assertCanAssignRole } from '../roles/roles.policy';
import * as roleRepo from '../roles/roles.repository';
import { toInvitationDto, toMemberDto } from './users.mapper';
import {
  INVITATION_TTL_MS,
  assertCanChangeMember,
  assertKeepsAnOwner,
  assertNotSelfChange,
} from './users.policy';
import * as repo from './users.repository';

const canSeeSensitive = (auth: AuthContext) => auth.permissions.has('user.update');

/** Write audit events for a tenant in one transaction (activity_events is under RLS). */
async function audit(
  tenantId: string,
  events: Omit<Parameters<typeof recordActivity>[1], 'tenantId'>[],
  tx?: Prisma.TransactionClient,
) {
  if (events.length === 0) return;
  const run = async (t: Prisma.TransactionClient) => {
    await t.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    for (const e of events) await recordActivity(t, { tenantId, ...e });
  };
  return tx ? run(tx) : prisma.$transaction(run);
}

// ---------------------------------------------------------------------------
// Team list and detail
// ---------------------------------------------------------------------------

export async function list(
  auth: AuthContext,
  q: {
    status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
    q?: string;
    cursor?: string;
    limit: number;
  },
) {
  const rows = await repo.listMembers(auth.tenantId, {
    status: q.status,
    q: q.q,
    branchIds: auth.branchIds,
    take: q.limit + 1,
    cursor: decodeCursor(q.cursor),
  });
  // Cursor on the membership id, which is what Prisma pages by.
  const page = toCursorPage(
    rows.map((r) => ({ ...r, id: r.id })),
    q.limit,
  );
  const sensitive = canSeeSensitive(auth);
  return { ...page, items: page.items.map((m) => toMemberDto(m, { sensitive })) };
}

export async function get(auth: AuthContext, userId: string, requestId: string) {
  const m = await repo.findMember(auth.tenantId, userId);
  if (!m || m.status === 'INVITED') throw AppError.notFound('Team member');
  authorize(auth, {
    permission: 'user.read',
    resource: { tenantId: m.tenantId, branchId: m.branchId },
  });
  const sensitive = canSeeSensitive(auth);
  if (sensitive && (m.phone || m.employeeNumber)) {
    // spec §19 insider misuse: access to personal details is logged.
    logger.info({
      event: 'user.sensitive_viewed',
      tenantId: auth.tenantId,
      actorId: auth.userId,
      subjectId: userId,
      requestId,
    });
  }
  return toMemberDto(m, { sensitive });
}

// ---------------------------------------------------------------------------
// Invitations (spec §6.2: single-use, expiring tokens; email to the invitee)
// ---------------------------------------------------------------------------

async function loadAssignableRole(auth: AuthContext, roleId: string) {
  const role = await roleRepo.findRoleForTenant(auth.tenantId, roleId);
  if (!role) {
    throw new AppError('VALIDATION_ERROR', 'Choose a role from the list.', [
      { field: 'roleId', issue: 'role_invalid' },
    ]);
  }
  assertCanAssignRole(auth, { key: role.key, permissions: rolePermissionKeys(role) });
  return role;
}

async function assertBranchInTenant(auth: AuthContext, branchId: string | null | undefined) {
  if (!branchId) return;
  const branch = await withTenant(auth.tenantId, (tx) =>
    tx.branch.findUnique({ where: { id: branchId } }),
  );
  if (!branch) {
    throw new AppError('VALIDATION_ERROR', 'Choose a branch from the list.', [
      { field: 'branchId', issue: 'branch_invalid' },
    ]);
  }
  if (auth.branchIds && !auth.branchIds.includes(branchId)) throw AppError.forbidden();
}

async function sendInvitationEmail(
  to: string,
  token: string,
  companyName: string,
  inviterName: string,
  roleName: string,
) {
  const link = `${env.APP_URL}/invite/${token}`;
  try {
    await mailer.send({
      to,
      subject: `${inviterName} invited you to ${companyName} on WorkProof`,
      text: `Hello,\n\n${inviterName} invited you to join ${companyName} on WorkProof as ${roleName}.\n\nAccept the invitation here:\n${link}\n\nThe link works once and expires in 7 days. If you were not expecting this, you can ignore this email.`,
    });
  } catch (err) {
    logger.error({ err }, 'Invitation email could not be sent');
  }
}

export async function invite(auth: AuthContext, input: InviteUserInput, requestId: string) {
  // A member limited to one branch may only invite into that branch.
  const branchId = input.branchId ?? (auth.branchIds ? auth.branchIds[0]! : null);
  const role = await loadAssignableRole(auth, input.roleId);
  await assertBranchInTenant(auth, branchId);
  await assertCanAddPerson(auth.tenantId);

  const existingUser = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingUser) {
    const m = await repo.findMember(auth.tenantId, existingUser.id);
    if (m && m.status !== 'DEACTIVATED') {
      throw new AppError('CONFLICT', 'This person is already a member of your company.', [
        { field: 'email', issue: 'already_member' },
      ]);
    }
  }

  const token = newToken();
  const [tenant, inviter] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } }),
    prisma.user.findUniqueOrThrow({ where: { id: auth.userId } }),
  ]);

  const invitation = await prisma.$transaction(async (tx) => {
    // Inviting the same email again replaces the earlier, unused invitation.
    await tx.invitation.updateMany({
      where: { tenantId: auth.tenantId, email: input.email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const inv = await tx.invitation.create({
      data: {
        tenantId: auth.tenantId,
        email: input.email,
        roleId: role.id,
        branchId,
        tokenHash: hashToken(token),
        invitedBy: auth.userId,
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        jobTitle: input.jobTitle ?? null,
        employmentType: input.employmentType ?? null,
      },
      include: { role: { select: { id: true, key: true, name: true } } },
    });
    await audit(
      auth.tenantId,
      [
        {
          actorId: auth.userId,
          entityType: 'invitation',
          entityId: inv.id,
          action: 'invitation.sent',
          after: { email: input.email, roleKey: role.key, branchId },
          requestId,
        },
      ],
      tx,
    );
    return inv;
  });

  await sendInvitationEmail(input.email, token, tenant.name, inviter.name, role.name);
  return toInvitationDto(invitation);
}

export async function listInvitations(auth: AuthContext) {
  return (await repo.listOpenInvitations(auth.tenantId)).map(toInvitationDto);
}

export async function resendInvitation(auth: AuthContext, id: string, requestId: string) {
  const inv = await repo.findInvitation(auth.tenantId, id);
  if (!inv || inv.acceptedAt || inv.revokedAt) throw AppError.notFound('Invitation');
  const role = await loadAssignableRole(auth, inv.roleId);

  // A fresh token: the old link stops working (single-use, spec §6.2).
  const token = newToken();
  const updated = await prisma.invitation.update({
    where: { id },
    data: {
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      lastSentAt: new Date(),
    },
    include: { role: { select: { id: true, key: true, name: true } } },
  });
  await audit(auth.tenantId, [
    {
      actorId: auth.userId,
      entityType: 'invitation',
      entityId: id,
      action: 'invitation.resent',
      requestId,
    },
  ]);
  const [tenant, inviter] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: auth.tenantId } }),
    prisma.user.findUniqueOrThrow({ where: { id: auth.userId } }),
  ]);
  await sendInvitationEmail(inv.email, token, tenant.name, inviter.name, role.name);
  return toInvitationDto(updated);
}

export async function revokeInvitation(auth: AuthContext, id: string, requestId: string) {
  const inv = await repo.findInvitation(auth.tenantId, id);
  if (!inv || inv.acceptedAt || inv.revokedAt) throw AppError.notFound('Invitation');
  await prisma.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(auth.tenantId, [
    {
      actorId: auth.userId,
      entityType: 'invitation',
      entityId: id,
      action: 'invitation.revoked',
      after: { email: inv.email },
      requestId,
    },
  ]);
}

// ---------------------------------------------------------------------------
// Audit timeline
// ---------------------------------------------------------------------------

/** A member's audit timeline: only for people who can open that member. */
export async function activity(auth: AuthContext, userId: string, q: TimelineQuery) {
  const m = await repo.findMember(auth.tenantId, userId);
  if (!m || m.status === 'INVITED') throw AppError.notFound('Team member');
  authorize(auth, {
    permission: 'user.read',
    resource: { tenantId: m.tenantId, branchId: m.branchId },
  });
  return auditLog.timeline(auth, { type: 'user', id: userId }, q);
}

// ---------------------------------------------------------------------------
// Changing a member: role, branch, status, employment details
// ---------------------------------------------------------------------------

export async function update(
  auth: AuthContext,
  userId: string,
  input: UpdateUserInput,
  requestId: string,
) {
  const m = await repo.findMember(auth.tenantId, userId);
  if (!m || m.status === 'INVITED') throw AppError.notFound('Team member');
  authorize(auth, {
    permission: 'user.update',
    resource: { tenantId: m.tenantId, branchId: m.branchId },
  });
  assertNotSelfChange(auth, userId, input);
  assertCanChangeMember(auth, m);

  const data: Prisma.MembershipUncheckedUpdateInput = {};
  const events: Omit<Parameters<typeof recordActivity>[1], 'tenantId'>[] = [];
  const base = { actorId: auth.userId, entityType: 'user', entityId: userId, requestId };
  const isOwner = m.role.key === OWNER_ROLE_KEY && m.role.isSystemRole;

  if (input.roleId !== undefined && input.roleId !== m.roleId) {
    authorize(auth, { permission: 'role.assign' });
    const role = await loadAssignableRole(auth, input.roleId);
    if (isOwner && m.status === 'ACTIVE' && role.key !== OWNER_ROLE_KEY) {
      assertKeepsAnOwner(await repo.countActiveOwners(auth.tenantId), true);
    }
    data.roleId = role.id;
    events.push({
      ...base,
      action: 'user.role_changed',
      before: { role: m.role.key },
      after: { role: role.key },
    });
  }

  if (input.branchId !== undefined && input.branchId !== m.branchId) {
    await assertBranchInTenant(auth, input.branchId);
    data.branchId = input.branchId;
    events.push({
      ...base,
      action: 'user.branch_changed',
      before: { branchId: m.branchId },
      after: { branchId: input.branchId },
    });
  }

  let endSessions = false;
  if (input.status !== undefined && input.status !== m.status) {
    if (input.status !== 'ACTIVE' && isOwner && m.status === 'ACTIVE') {
      assertKeepsAnOwner(await repo.countActiveOwners(auth.tenantId), true);
    }
    data.status = input.status;
    data.statusChangedAt = new Date();
    data.statusReason = input.status === 'ACTIVE' ? null : (input.statusReason ?? null);
    endSessions = input.status !== 'ACTIVE';
    const action =
      input.status === 'ACTIVE'
        ? 'user.reactivated'
        : input.status === 'SUSPENDED'
          ? 'user.suspended'
          : 'user.deactivated';
    events.push({
      ...base,
      action,
      before: { status: m.status },
      after: { status: input.status },
      reason: input.status === 'ACTIVE' ? null : (input.statusReason ?? null),
    });
  }

  const details: (keyof UpdateUserInput)[] = [
    'jobTitle',
    'employmentType',
    'phone',
    'employeeNumber',
  ];
  const changedDetails = details.filter(
    (k) => input[k] !== undefined && input[k] !== (m as unknown as Record<string, unknown>)[k],
  );
  if (changedDetails.length > 0) {
    for (const k of changedDetails) (data as Record<string, unknown>)[k] = input[k];
    // Sensitive values are not copied into the audit log, only which fields changed.
    events.push({ ...base, action: 'user.updated', after: { fields: changedDetails } });
  }

  // Skills: tidy (no repeats, case-insensitive) and only saved when they really change.
  if (input.skills !== undefined) {
    const seen = new Set<string>();
    const skills = input.skills.filter((s) => {
      const k = s.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (JSON.stringify(skills) !== JSON.stringify(m.skills)) {
      (data as Record<string, unknown>).skills = skills;
      events.push({
        ...base,
        action: 'user.updated',
        before: { skills: m.skills },
        after: { fields: ['skills'], skills },
      });
    }
  }

  if (events.length === 0) return toMemberDto(m, { sensitive: canSeeSensitive(auth) });

  await prisma.$transaction(async (tx) => {
    await tx.membership.update({ where: { id: m.id }, data });
    if (endSessions) {
      // Suspended or deactivated people are signed out of this company at once (spec §14).
      await tx.session.updateMany({
        where: { userId, activeTenantId: auth.tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await audit(auth.tenantId, events, tx);
  });

  return toMemberDto((await repo.findMember(auth.tenantId, userId))!, {
    sensitive: canSeeSensitive(auth),
  });
}

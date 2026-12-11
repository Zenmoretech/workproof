import type { InvitationRow, MemberRow } from './users.repository';

/**
 * A company member. `id` is the user's id. Phone and employee number are
 * sensitive (spec §6.2) and only included for people who may edit users.
 */
export function toMemberDto(m: MemberRow, opts: { sensitive: boolean }) {
  return {
    id: m.userId,
    membershipId: m.id,
    name: m.user.name,
    email: m.user.email,
    emailVerified: m.user.emailVerifiedAt !== null,
    status: m.status,
    statusChangedAt: m.statusChangedAt?.toISOString() ?? null,
    statusReason: m.statusReason,
    role: { id: m.role.id, key: m.role.key, name: m.role.name },
    branch: m.branch ? { id: m.branch.id, name: m.branch.name } : null,
    jobTitle: m.jobTitle,
    employmentType: m.employmentType,
    skills: m.skills,
    lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null,
    joinedAt: m.createdAt.toISOString(),
    ...(opts.sensitive ? { phone: m.phone, employeeNumber: m.employeeNumber } : {}),
  };
}
export type MemberDto = ReturnType<typeof toMemberDto>;

export function toInvitationDto(i: InvitationRow) {
  return {
    id: i.id,
    email: i.email,
    role: i.role,
    branchId: i.branchId,
    status: i.expiresAt <= new Date() ? ('EXPIRED' as const) : ('PENDING' as const),
    expiresAt: i.expiresAt.toISOString(),
    lastSentAt: i.lastSentAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
  };
}

import { prisma, type Prisma, withTenant } from '@workproof/db';
import { hashToken } from '../../common/security/tokens';

/** The only file in the auth module that talks to the database (plan conventions). */

export function findUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email } });
}

export function findUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

export function findOwnerRole() {
  return prisma.role.findFirst({ where: { tenantId: null, key: 'owner', isSystemRole: true } });
}

export async function slugIsFree(slug: string) {
  return (await prisma.tenant.count({ where: { slug } })) === 0;
}

export function recordFailedLogin(userId: string, lockUntil: Date | null) {
  return prisma.user.update({
    where: { id: userId },
    data: { failedLoginCount: { increment: 1 }, ...(lockUntil ? { lockedUntil: lockUntil } : {}) },
  });
}

export function recordSuccessfulLogin(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
}

/** The tenant to open after sign-in: the most recent active membership. */
export async function defaultTenantFor(userId: string) {
  const m = await prisma.membership.findFirst({
    where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
    orderBy: { createdAt: 'asc' },
    select: { tenantId: true },
  });
  if (m) return m.tenantId;
  // Customer-portal users have no membership: open the company that invited them.
  const p = await prisma.portalAccount.findFirst({
    where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
    orderBy: { createdAt: 'asc' },
    select: { tenantId: true },
  });
  return p?.tenantId ?? null;
}

/** The user's active portal account in a company, if any (customer portal, F11). */
export function activePortalAccount(userId: string, tenantId: string) {
  return prisma.portalAccount.findFirst({
    where: { userId, tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
  });
}

export function activeMembership(userId: string, tenantId: string) {
  return prisma.membership.findFirst({
    where: { userId, tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
  });
}

/** Everything GET /auth/me returns, in one round trip. */
export function loadMe(sessionId: string) {
  return prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      user: {
        include: {
          memberships: {
            where: { status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
            include: {
              tenant: true,
              role: { include: { permissions: { include: { permission: true } } } },
            },
            orderBy: { createdAt: 'asc' },
          },
          portalAccounts: {
            where: { status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
            // The customer's name is read separately, inside its company (RLS).
            include: { tenant: { select: { id: true, name: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  });
}
export type MeRow = Prisma.PromiseReturnType<typeof loadMe>;

export async function issueUserToken(
  userId: string,
  purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET',
  token: string,
  ttlMs: number,
) {
  await prisma.$transaction([
    // Only the newest link of each kind works.
    prisma.userToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.userToken.create({
      data: {
        userId,
        purpose,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ttlMs),
      },
    }),
  ]);
}

/** Marks a valid, unused, unexpired token as used and returns it; null otherwise. */
export async function consumeUserToken(
  token: string,
  purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET',
) {
  const row = await prisma.userToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt <= new Date()) return null;
  const { count } = await prisma.userToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  return count === 1 ? row : null; // lost a race with another request using the same link
}

export function findPortalAccountByToken(token: string) {
  return prisma.portalAccount.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { tenant: true },
  });
}

/** A customer's name, read inside its company (customers are under RLS). */
export function customerName(tenantId: string, customerId: string) {
  return withTenant(tenantId, (tx) =>
    tx.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } }),
  );
}

export function findInvitationByToken(token: string) {
  return prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { tenant: true, role: true },
  });
}

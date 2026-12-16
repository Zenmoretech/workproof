import { isPermission } from '@workproof/shared';
import type { MeRow } from './auth.repository';

type MeWithPortal = MeRow & {
  portalCustomer: { id: string; name: string } | null;
  legal: { termsVersion: string; privacyVersion: string; needsAcceptance: boolean };
};

/** GET /auth/me response: who is signed in, which company is open, what they may do. */
export function toMeDto(row: MeWithPortal) {
  const { user } = row;
  const active = user.memberships.find((m) => m.tenantId === row.activeTenantId) ?? null;
  const account = active
    ? null
    : (user.portalAccounts.find((p) => p.tenantId === row.activeTenantId) ?? null);
  const portal =
    account && row.portalCustomer ? { ...account, customer: row.portalCustomer } : null;

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      language: user.language,
      emailVerified: user.emailVerifiedAt !== null,
      mfaEnabled: user.mfaEnabledAt !== null,
      isPlatformAdmin: user.isPlatformAdmin,
    },
    activeTenant: active
      ? {
          id: active.tenant.id,
          name: active.tenant.name,
          slug: active.tenant.slug,
          countryCode: active.tenant.countryCode,
          timezone: active.tenant.timezone,
          baseCurrency: active.tenant.baseCurrency.trim(),
          defaultLanguage: active.tenant.defaultLanguage,
          /** Set when the owner asked to close the account: the day it closes. */
          closesAt: active.tenant.closesAt?.toISOString() ?? null,
        }
      : null,
    membership: active
      ? {
          id: active.id,
          branchId: active.branchId,
          role: { key: active.role.key, name: active.role.name },
          permissions: active.role.permissions
            .map((rp) => rp.permission.key)
            .filter(isPermission)
            .sort(),
        }
      : null,
    memberships: user.memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantName: m.tenant.name,
      roleName: m.role.name,
    })),
    /**
     * Set when the open company is one the user reaches as a customer (portal),
     * not as a member. Customers never get a membership or permissions.
     */
    /** Whether the user still has to accept the current Terms and Privacy Policy. */
    legal: {
      termsVersion: row.legal.termsVersion,
      privacyVersion: row.legal.privacyVersion,
      needsAcceptance: row.legal.needsAcceptance,
    },
    portal: portal
      ? {
          tenantId: portal.tenant.id,
          companyName: portal.tenant.name,
          customerId: portal.customer.id,
          customerName: portal.customer.name,
        }
      : null,
  };
}
export type MeDto = ReturnType<typeof toMeDto>;

import type { Permission } from '@workproof/shared';

/**
 * The authenticated caller. Set by `authenticate` + `tenantContext` (built in F1).
 * Everything here comes from the session and the active membership, never from
 * the request body (spec §14).
 */
export interface AuthContext {
  userId: string;
  sessionId: string;
  /** From the active membership, never from the client. */
  tenantId: string;
  membershipId: string;
  /** The member's role key, e.g. "owner", "dispatcher" or a custom role key. */
  roleKey: string;
  permissions: ReadonlySet<Permission>;
  /** Branches this member may work in. `null` = every branch in the tenant. */
  branchIds: readonly string[] | null;
  /** Set for customer-portal users: they only see records shared with this customer. */
  customerId: string | null;
}

/** A signed-in customer in the customer portal. Set by portalContext. */
export interface PortalContext {
  userId: string;
  sessionId: string;
  tenantId: string;
  /** The only customer whose records this caller may see. */
  customerId: string;
  portalAccountId: string;
  /** The person's name, recorded on their decisions. */
  name: string;
}

export interface SessionContext {
  id: string;
  userId: string;
  activeTenantId: string | null;
  mfaPending: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    emailVerifiedAt: Date | null;
    isPlatformAdmin: boolean;
    mfaEnabledAt: Date | null;
  };
}

declare global {
  namespace Express {
    interface Request {
      /** The raw JSON body bytes, for webhook signature checks. */
      rawBody?: Buffer;
      id: string;
      auth?: AuthContext;
      /** A signed-in customer (portal routes only). */
      portal?: PortalContext;
      /** The signed-in user's session, set by authenticate(). */
      session?: SessionContext;
      valid?: { body?: unknown; query?: unknown; params?: unknown };
    }
  }
}

export {};

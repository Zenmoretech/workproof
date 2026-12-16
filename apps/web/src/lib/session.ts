import 'server-only';
import { cache } from 'react';
import { serverGet } from './server-api';

/** Mirror of the API's GET /auth/me response (apps/api auth.mapper.ts). */
export interface Me {
  user: {
    id: string;
    email: string;
    name: string;
    language: string | null;
    emailVerified: boolean;
    mfaEnabled: boolean;
    isPlatformAdmin: boolean;
  };
  activeTenant: {
    id: string;
    name: string;
    slug: string;
    countryCode: string;
    timezone: string;
    baseCurrency: string;
    defaultLanguage: string;
    /** Set when the owner asked to close the account: the day it closes. */
    closesAt: string | null;
  } | null;
  membership: {
    id: string;
    branchId: string | null;
    role: { key: string; name: string };
    permissions: string[];
  } | null;
  memberships: { tenantId: string; tenantName: string; roleName: string }[];
  /** Whether the current Terms of Service and Privacy Policy still need accepting. */
  legal: { termsVersion: string; privacyVersion: string; needsAcceptance: boolean };
  /** Set when the user is signed in as a customer of the open company (customer portal). */
  portal: {
    tenantId: string;
    companyName: string;
    customerId: string;
    customerName: string;
  } | null;
}

/** The signed-in user for this request, or null. Fetched once per request. */
export const getMe = cache(() => serverGet<Me>('/auth/me'));

/** Where a signed-in user starts: field staff go to the staff app. */
export function homeFor(me: Me): string {
  if (me.portal) return '/portal';
  if (!me.activeTenant) return '/login';
  return me.membership?.role.key === 'field_staff' ? '/staff' : '/app/overview';
}

/** Mirrors of the API's company and branch DTOs (apps/api tenants/branches mappers). */
export interface Company {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  timezone: string;
  baseCurrency: string;
  defaultLanguage: string;
  businessCategory: string | null;
  /** Days to keep precise evidence locations (spec §8). */
  locationRetentionDays?: number;
  status: string;
}

/** GET /company/closure (apps/api tenants/closure.ts). */
export interface ClosureStatus {
  requested: boolean;
  requestedAt: string | null;
  requestedBy: string | null;
  closesAt: string | null;
  deleteAfter: string | null;
  exportWindowDays: number;
  deleteAfterClosedDays: number;
  legalHold: boolean;
}

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  timezone: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface Onboarding {
  steps: { key: string; href: string; done: boolean }[];
  completed: number;
  total: number;
}

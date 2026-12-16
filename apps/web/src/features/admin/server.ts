import 'server-only';
import { serverGet } from '@/lib/server-api';
import type { PlanView } from './components/AdminManagers';

export interface TenantView {
  id: string;
  name: string;
  slug: string;
  countryCode: string;
  status: string;
  statusReason: string | null;
  closesAt: string | null;
  closedAt: string | null;
  legalHoldAt: string | null;
  legalHoldReason: string | null;
  createdAt: string;
  plan: { key: string; name: string; status: string } | null;
  usage: { users: number; jobsThisMonth: number; storageBytes: number };
}

export const adminTenants = () => serverGet<TenantView[]>('/admin/tenants').then((x) => x ?? []);
export const adminPlans = () => serverGet<PlanView[]>('/admin/plans').then((x) => x ?? []);
export const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;

/** Mirrors of the API's F2 DTOs (apps/api users/roles mappers). */
export type MemberStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
export type EmploymentType = 'EMPLOYEE' | 'CONTRACTOR' | 'SUBCONTRACTOR';

export interface Member {
  id: string;
  membershipId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  status: MemberStatus;
  statusChangedAt: string | null;
  statusReason: string | null;
  role: { id: string; key: string; name: string };
  branch: { id: string; name: string } | null;
  jobTitle: string | null;
  employmentType: EmploymentType | null;
  /** What the person can do, for matching people to jobs (spec §6.2). */
  skills: string[];
  lastLoginAt: string | null;
  joinedAt: string;
  /** Only present for viewers who may edit users. */
  phone?: string | null;
  employeeNumber?: string | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: { id: string; key: string; name: string };
  branchId: string | null;
  status: 'PENDING' | 'EXPIRED';
  expiresAt: string;
  lastSentAt: string;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  editable: boolean;
  permissions: string[];
  memberCount: number;
}

export interface PermissionInfo {
  key: string;
  group: string;
  description: string;
}

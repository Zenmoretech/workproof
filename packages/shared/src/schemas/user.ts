import { z } from 'zod';
import { TENANT_PERMISSIONS } from '../constants/permissions';
import { emailSchema } from './auth';

/** F2 request shapes (users, invitations, roles). */

export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'CONTRACTOR', 'SUBCONTRACTOR'] as const;

/** Statuses an administrator can set. INVITED only comes from an open invitation. */
export const SETTABLE_USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] as const;

const permissionKey = z.enum(TENANT_PERMISSIONS as [string, ...string[]], 'permission_invalid');

export const inviteUserSchema = z.object({
  email: emailSchema,
  roleId: z.string().uuid('role_invalid'),
  /** Limit the person to one branch; leave empty for the whole company. */
  branchId: z.string().uuid().nullable().optional(),
  jobTitle: z.string().trim().max(120).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
});
export type InviteUserInput = z.infer<typeof inviteUserSchema>;

export const updateUserSchema = z
  .object({
    roleId: z.string().uuid('role_invalid'),
    branchId: z.string().uuid().nullable(),
    status: z.enum(SETTABLE_USER_STATUSES),
    /** Why the person was suspended or deactivated (kept in the audit trail). */
    statusReason: z.string().trim().max(500).nullable(),
    jobTitle: z.string().trim().max(120).nullable(),
    employmentType: z.enum(EMPLOYMENT_TYPES).nullable(),
    phone: z.string().trim().max(40).nullable(),
    employeeNumber: z.string().trim().max(60).nullable(),
    /** What the person can do (spec §6.5), e.g. "AC service". Shown on the dispatch board. */
    skills: z.array(z.string().trim().min(1, 'required').max(40)).max(20),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing_to_update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const userListQuery = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'too_short').max(60),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(permissionKey).max(100).default([]),
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const rolePermissionsSchema = z.object({
  permissions: z.array(permissionKey).max(100),
});

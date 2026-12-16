import { prisma, withTenant } from '@workproof/db';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { assertOwner } from './closure';

/**
 * GET /company/export — everything the company holds, in one JSON file, for an
 * owner (data portability; the 30 days after asking to close the account).
 *
 * Only this company's records are read (RLS and explicit tenant filters, AC-14).
 * Secrets never leave: no password or token hashes, no integration keys, no
 * private storage keys. Evidence files themselves are downloaded from each job;
 * this file lists them with their hash, so a download can be checked against it.
 */
export async function exportCompany(auth: AuthContext, requestId: string) {
  assertOwner(auth);
  const tenantId = auth.tenantId;

  const company = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    omit: {
      jobSequence: true,
      quoteSequence: true,
      invoiceSequence: true,
      projectSequence: true,
    },
  });
  const [members, roles, invitations, portalAccounts] = await Promise.all([
    prisma.membership.findMany({
      where: { tenantId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        role: { select: { key: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.role.findMany({
      where: { tenantId },
      include: { permissions: { include: { permission: { select: { key: true } } } } },
    }),
    prisma.invitation.findMany({ where: { tenantId }, omit: { tokenHash: true } }),
    prisma.portalAccount.findMany({ where: { tenantId }, omit: { tokenHash: true } }),
  ]);

  const data = await withTenant(tenantId, async (tx) => {
    const d = {
      branches: await tx.branch.findMany(),
      customers: await tx.customer.findMany({ orderBy: { createdAt: 'asc' } }),
      customerSites: await tx.customerSite.findMany(),
      customerContacts: await tx.customerContact.findMany(),
      customerNotes: await tx.customerNote.findMany(),
      jobTypes: await tx.jobType.findMany(),
      checklistTemplates: await tx.checklistTemplate.findMany({ include: { items: true } }),
      customFields: await tx.customField.findMany(),
      projects: await tx.project.findMany(),
      servicePlans: await tx.recurringJob.findMany(),
      jobs: await tx.job.findMany({ orderBy: { jobNumber: 'asc' } }),
      jobAssignments: await tx.jobAssignment.findMany(),
      jobTasks: await tx.jobTask.findMany(),
      jobComments: await tx.jobComment.findMany(),
      checklistAnswers: await tx.jobChecklistResponse.findMany(),
      evidence: await tx.evidenceFile.findMany({
        omit: { objectKey: true, thumbnailKey: true },
        orderBy: { createdAt: 'asc' },
      }),
      approvals: await tx.approval.findMany(),
      taxRates: await tx.taxRate.findMany(),
      quotes: await tx.quote.findMany({ include: { lines: true } }),
      invoices: await tx.invoice.findMany({ include: { lines: true } }),
      payments: await tx.payment.findMany(),
      expenses: await tx.expense.findMany(),
      customerRequests: await tx.customerRequest.findMany(),
      timeOff: await tx.timeOff.findMany(),
      automationRules: await tx.automationRule.findMany(),
      // Which services were connected; their keys stay secret.
      integrations: await tx.integration.findMany({
        select: { provider: true, status: true, connectedAt: true, disconnectedAt: true },
      }),
      activityLog: await tx.activityEvent.findMany({ orderBy: { occurredAt: 'asc' } }),
    };
    await recordActivity(tx, {
      tenantId,
      actorId: auth.userId,
      entityType: 'tenant',
      entityId: tenantId,
      action: 'company.exported',
      metadata: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.length])),
      requestId,
    });
    return d;
  });

  const file = {
    format: 'workproof-company-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    company,
    members: members.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      status: m.status,
      branchId: m.branchId,
      jobTitle: m.jobTitle,
      employmentType: m.employmentType,
      phone: m.phone,
      employeeNumber: m.employeeNumber,
      skills: m.skills,
      joinedAt: m.createdAt,
    })),
    roles: roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      permissions: r.permissions.map((p) => p.permission.key).sort(),
    })),
    invitations,
    portalAccounts,
    ...data,
  };
  // Money and quantities are Decimals (they serialise as exact strings).
  return JSON.stringify(file, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2);
}

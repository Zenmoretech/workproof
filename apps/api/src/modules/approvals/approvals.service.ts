import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  formatJobNumber,
  type ApprovalDecisionInput,
  type ApprovalOverrideInput,
  type ApprovalRequestInput,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { storage } from '../../adapters/storage/s3';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { activeMembersWith } from '../../common/members';
import { hashToken, newToken } from '../../common/security/tokens';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';
import { publish } from '../events/events';
import { textCustomer } from '../integrations/outbound';
import { jobScope } from '../jobs/jobs.policy';
import { deliverNotifications, queueNotifications } from '../notifications/notifications.service';

/**
 * F11 approvals (spec §6.8, AC-08). Every submission of a job that needs approval
 * opens one request per approver (supervisor and/or customer), tied to that job
 * and that submission number. A decision must name the submission it is about,
 * so nobody approves work they were not shown.
 */

type Ctx = { auth: AuthContext; requestId: string };
type ApprovalRow = Prisma.ApprovalGetPayload<object>;

const LINK_DAYS = 7;

/** An email to send after the transaction commits (customer links, receipts). */
export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

/** A text (SMS or WhatsApp) for a customer who prefers one, sent if the company is connected. */
export interface OutgoingText {
  customerId: string;
  text: string;
}

export interface ApprovalSideEffects {
  notificationIds: string[];
  mails: OutgoingMail[];
  texts: OutgoingText[];
}

const none = (): ApprovalSideEffects => ({ notificationIds: [], mails: [], texts: [] });

export async function sendAfterCommit(tenantId: string, fx: ApprovalSideEffects) {
  await deliverNotifications(tenantId, fx.notificationIds);
  for (const m of fx.mails) {
    await mailer.send(m).catch(() => undefined);
  }
  for (const t of fx.texts ?? []) await textCustomer(tenantId, t.customerId, t.text);
}

// ---------------------------------------------------------------------------
// Opening requests when work is submitted
// ---------------------------------------------------------------------------

type JobForApproval = {
  id: string;
  tenantId: string;
  jobNumber: number;
  title: string;
  approvalPolicy: string;
  branchId: string | null;
  customerId: string;
};

async function customerContact(tx: TenantTx, customerId: string) {
  const c = await tx.customer.findUnique({
    where: { id: customerId },
    include: { contacts: { where: { isPrimary: true }, take: 1 } },
  });
  const primary = c?.contacts[0];
  if (primary?.email) return { id: primary.id, name: primary.name, email: primary.email };
  if (c?.email) return { id: null, name: c.name, email: c.email };
  return null;
}

/** What the approver is shown: kept with the request, so the record says exactly what was approved. */
async function snapshot(tx: TenantTx, jobId: string, customerOnly: boolean) {
  const job = await tx.job.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      tasks: true,
      responses: true,
      checklist: { include: { items: true } },
      evidence: {
        where: {
          status: 'AVAILABLE',
          deletedAt: null,
          ...(customerOnly ? { visibility: 'CUSTOMER_VISIBLE' } : {}),
        },
        select: { id: true },
      },
    },
  });
  return {
    evidenceIds: job.evidence.map((e) => e.id),
    summary: {
      jobNumber: formatJobNumber(job.jobNumber),
      title: job.title,
      completedTasks: job.tasks.filter((t) => t.status === 'DONE').map((t) => t.title),
      checklist: job.checklist
        ? {
            name: job.checklist.name,
            answered: job.responses.length,
            total: job.checklist.items.length,
          }
        : null,
      submittedAt: job.submittedAt?.toISOString() ?? null,
    },
  };
}

function linkMail(
  company: string,
  job: { jobNumber: number; title: string },
  to: string,
  token: string,
) {
  const ref = `${formatJobNumber(job.jobNumber)} ${job.title}`;
  return {
    to,
    subject: `Please review the completed work: ${ref}`,
    text:
      `${company} has finished ${ref} and asks for your approval.\n\n` +
      `Review the work and approve it, or say what needs fixing:\n${env.APP_URL}/approve/${token}\n\n` +
      `This link works once and expires in ${LINK_DAYS} days.`,
  };
}

/** The same request as a short text, for customers who prefer SMS or WhatsApp. */
function linkText(company: string, job: { jobNumber: number; title: string }, token: string) {
  return (
    `${company}: please review ${formatJobNumber(job.jobNumber)} ${job.title} and approve it ` +
    `or say what needs fixing: ${env.APP_URL}/approve/${token} (expires in ${LINK_DAYS} days)`
  );
}

async function newLink(tx: TenantTx, tenantId: string, approvalId: string) {
  const token = newToken();
  // approval_links is not under RLS; it still goes through the open transaction.
  await tx.approvalLink.deleteMany({ where: { approvalId } });
  await tx.approvalLink.create({
    data: {
      tokenHash: hashToken(token),
      tenantId,
      approvalId,
      expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
    },
  });
  await tx.approval.update({ where: { id: approvalId }, data: { linkSentAt: new Date() } });
  return token;
}

/**
 * Called in the same transaction that moves a job to awaiting approval: bumps the
 * submission number, cancels requests about earlier submissions, and opens new ones.
 */
export async function openApprovals(
  tx: TenantTx,
  ctx: Ctx,
  job: JobForApproval,
): Promise<ApprovalSideEffects> {
  const fx = none();
  const { approvalVersion: version } = await tx.job.update({
    where: { id: job.id },
    data: { approvalVersion: { increment: 1 } },
    select: { approvalVersion: true },
  });
  await tx.approval.updateMany({
    where: { jobId: job.id, status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] } },
    data: { status: 'CANCELLED' },
  });

  const company =
    (await tx.tenant.findUnique({ where: { id: job.tenantId }, select: { name: true } }))?.name ??
    'WorkProof';

  if (job.approvalPolicy === 'SUPERVISOR' || job.approvalPolicy === 'BOTH') {
    const s = await snapshot(tx, job.id, false);
    const a = await tx.approval.create({
      data: {
        tenantId: job.tenantId,
        jobId: job.id,
        approverType: 'SUPERVISOR',
        requestVersion: version,
        evidenceIds: s.evidenceIds,
        summary: s.summary,
        requestedBy: ctx.auth.userId,
      },
    });
    fx.notificationIds.push(
      ...(await queueNotifications(tx, {
        tenantId: job.tenantId,
        eventType: 'approval.requested',
        userIds: await activeMembersWith(job.tenantId, ['approval.review'], job.branchId, tx),
        payload: { jobId: job.id, jobNumber: job.jobNumber, title: job.title },
        dedupeKey: `approval.requested:${a.id}`,
        excludeUserId: ctx.auth.userId,
      })),
    );
  }

  if (job.approvalPolicy === 'CUSTOMER' || job.approvalPolicy === 'BOTH') {
    const s = await snapshot(tx, job.id, true);
    const contact = await customerContact(tx, job.customerId);
    const a = await tx.approval.create({
      data: {
        tenantId: job.tenantId,
        jobId: job.id,
        approverType: 'CUSTOMER',
        approverId: contact?.id ?? null,
        approverName: contact?.name ?? null,
        approverEmail: contact?.email ?? null,
        requestVersion: version,
        evidenceIds: s.evidenceIds,
        summary: s.summary,
        requestedBy: ctx.auth.userId,
      },
    });
    // No email on file: a manager sends the link from the job page instead.
    if (contact?.email) {
      const token = await newLink(tx, job.tenantId, a.id);
      fx.mails.push(linkMail(company, job, contact.email, token));
      fx.texts.push({ customerId: job.customerId, text: linkText(company, job, token) });
    }
  }

  await recordActivity(tx, {
    tenantId: job.tenantId,
    actorId: null,
    source: 'system',
    entityType: 'job',
    entityId: job.id,
    action: 'approval.requested',
    metadata: { requestVersion: version, policy: job.approvalPolicy },
    requestId: ctx.requestId,
  });
  return fx;
}

// ---------------------------------------------------------------------------
// Deciding
// ---------------------------------------------------------------------------

function assertDecidable(a: ApprovalRow, requestVersion: number) {
  if (a.status !== 'PENDING' && a.status !== 'CLARIFICATION_REQUESTED') {
    throw new AppError('CONFLICT', 'This approval request has already been decided or replaced.');
  }
  if (a.requestVersion !== requestVersion) {
    throw new AppError(
      'CONFLICT',
      'The work has been resubmitted since this request. Please review the latest version.',
      [{ field: 'requestVersion', issue: 'version_mismatch', meta: { current: a.requestVersion } }],
    );
  }
}

/**
 * Applies a decision to the request and to the job: all approvals in -> completed;
 * a rejection -> rework required (other open requests for that submission close);
 * a clarification request keeps the job waiting and tells the managers.
 */
async function applyDecision(
  tx: TenantTx,
  ctx: { tenantId: string; actorId: string | null; requestId: string },
  a: ApprovalRow,
  d: {
    decision: 'approved' | 'rejected' | 'clarification';
    comment: string | null;
    decidedByName: string | null;
    overrideReason?: string;
  },
): Promise<ApprovalSideEffects> {
  const fx = none();
  const now = new Date();
  const status =
    d.decision === 'approved'
      ? d.overrideReason
        ? 'OVERRIDDEN'
        : 'APPROVED'
      : d.decision === 'rejected'
        ? 'REJECTED'
        : 'CLARIFICATION_REQUESTED';

  // Only from the state we read: a double click cannot decide twice.
  const { count } = await tx.approval.updateMany({
    where: { id: a.id, status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] } },
    data: {
      status,
      comment: d.comment,
      decidedAt: now,
      decidedBy: ctx.actorId,
      decidedByName: d.decidedByName,
      overrideReason: d.overrideReason ?? null,
    },
  });
  if (count !== 1)
    throw new AppError('CONFLICT', 'This approval request has already been decided.');

  const job = await tx.job.findUniqueOrThrow({
    where: { id: a.jobId },
    include: { assignments: { where: { assignmentStatus: { not: 'REMOVED' } } } },
  });
  await recordActivity(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.actorId,
    source: ctx.actorId ? 'user' : 'integration',
    entityType: 'job',
    entityId: job.id,
    action: d.overrideReason ? 'approval.overridden' : `approval.${d.decision}`,
    reason: d.overrideReason ?? d.comment,
    metadata: {
      approvalId: a.id,
      approverType: a.approverType,
      requestVersion: a.requestVersion,
      evidenceShown: Array.isArray(a.evidenceIds) ? a.evidenceIds.length : 0,
      decidedBy: d.decidedByName,
      ...(d.overrideReason ? { decision: d.decision } : {}),
    },
    requestId: ctx.requestId,
  });
  const payload = {
    jobId: job.id,
    jobNumber: job.jobNumber,
    title: job.title,
    reason: d.comment ?? d.overrideReason ?? null,
    actorName: d.decidedByName,
  };
  const managers = await activeMembersWith(
    ctx.tenantId,
    ['job.assign', 'job.close'],
    job.branchId,
    tx,
  );

  if (d.decision === 'clarification') {
    fx.notificationIds.push(
      ...(await queueNotifications(tx, {
        tenantId: ctx.tenantId,
        eventType: 'approval.clarification_requested',
        userIds: managers,
        payload,
        dedupeKey: `approval.clarification:${a.id}:${now.toISOString()}`,
      })),
    );
    return fx;
  }

  if (d.decision === 'rejected') {
    await tx.approval.updateMany({
      where: {
        jobId: job.id,
        id: { not: a.id },
        status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
      },
      data: { status: 'CANCELLED' },
    });
    if (job.status === 'AWAITING_APPROVAL') {
      await tx.job.update({
        where: { id: job.id },
        data: { status: 'REWORK_REQUIRED', statusReason: d.comment ?? d.overrideReason ?? null },
      });
      await recordActivity(tx, {
        tenantId: ctx.tenantId,
        actorId: ctx.actorId,
        source: ctx.actorId ? 'user' : 'integration',
        entityType: 'job',
        entityId: job.id,
        action: 'job.rework_required',
        before: { status: 'AWAITING_APPROVAL' },
        after: { status: 'REWORK_REQUIRED' },
        reason: d.comment ?? d.overrideReason ?? null,
        requestId: ctx.requestId,
      });
    }
    fx.notificationIds.push(
      ...(await queueNotifications(tx, {
        tenantId: ctx.tenantId,
        eventType: 'job.rework_required',
        userIds: [...job.assignments.map((x) => x.userId), ...managers],
        payload,
        dedupeKey: `job.rework_required:${job.id}:${a.id}`,
        excludeUserId: ctx.actorId,
      })),
    );
    return fx;
  }

  // Approved: complete the job once every request for this submission is in.
  const open = await tx.approval.count({
    where: {
      jobId: job.id,
      requestVersion: a.requestVersion,
      status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
    },
  });
  if (open === 0 && job.status === 'AWAITING_APPROVAL') {
    await tx.job.update({ where: { id: job.id }, data: { status: 'COMPLETED', completedAt: now } });
    await recordActivity(tx, {
      tenantId: ctx.tenantId,
      actorId: ctx.actorId,
      source: ctx.actorId ? 'user' : 'integration',
      entityType: 'job',
      entityId: job.id,
      action: 'job.completed',
      before: { status: 'AWAITING_APPROVAL' },
      after: { status: 'COMPLETED' },
      metadata: { decision: 'approved', requestVersion: a.requestVersion },
      requestId: ctx.requestId,
    });
  }
  return fx;
}

async function loadApproval(tx: TenantTx, auth: AuthContext, id: string) {
  const a = await tx.approval.findUnique({ where: { id } });
  if (!a) throw AppError.notFound('Approval');
  // The reviewer must be allowed to see the job (branch scope, AC-04).
  const visible = await tx.job.findFirst({
    where: { AND: [{ id: a.jobId }, jobScope(auth)] },
    select: { id: true },
  });
  if (!visible) throw AppError.notFound('Approval');
  return a;
}

async function userName(id: string) {
  return (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
}

/** POST /approvals/:id/decision by a signed-in reviewer (supervisor requests). */
export async function decide(ctx: Ctx, id: string, input: ApprovalDecisionInput) {
  const { auth } = ctx;
  const name = await userName(auth.userId);
  const fx = await withTenant(auth.tenantId, async (tx) => {
    const a = await loadApproval(tx, auth, id);
    if (!auth.permissions.has('approval.review')) throw AppError.forbidden();
    if (a.approverType === 'CUSTOMER') {
      throw new AppError(
        'FORBIDDEN',
        'Only the customer can decide this request. A manager can override it with a reason.',
      );
    }
    assertDecidable(a, input.requestVersion);
    return applyDecision(
      tx,
      { tenantId: auth.tenantId, actorId: auth.userId, requestId: ctx.requestId },
      a,
      { decision: input.decision, comment: input.comment ?? null, decidedByName: name },
    );
  });
  await sendAfterCommit(auth.tenantId, fx);
  return get(auth, id);
}

/** POST /approvals/:id/override: a manager decides instead, with a reason, visibly marked. */
export async function override(ctx: Ctx, id: string, input: ApprovalOverrideInput) {
  const { auth } = ctx;
  const name = await userName(auth.userId);
  const fx = await withTenant(auth.tenantId, async (tx) => {
    const a = await loadApproval(tx, auth, id);
    if (!auth.permissions.has('approval.override')) throw AppError.forbidden();
    assertDecidable(a, input.requestVersion);
    return applyDecision(
      tx,
      { tenantId: auth.tenantId, actorId: auth.userId, requestId: ctx.requestId },
      a,
      {
        decision: input.decision,
        comment: null,
        decidedByName: name,
        overrideReason: input.reason,
      },
    );
  });
  await sendAfterCommit(auth.tenantId, fx);
  return get(auth, id);
}

/**
 * The job page's "Approve" / "Send back" buttons go through here, so they are
 * recorded as the supervisor's decision on the open request. When only the
 * customer's request is open, the move is an override and needs a reason.
 */
export async function decideFromTransition(
  tx: TenantTx,
  ctx: Ctx,
  jobId: string,
  to: 'COMPLETED' | 'REWORK_REQUIRED',
  reason: string | undefined,
  overrideReason: string | undefined,
): Promise<ApprovalSideEffects> {
  const { auth } = ctx;
  const job = await tx.job.findUniqueOrThrow({
    where: { id: jobId },
    select: { approvalVersion: true },
  });
  const open = await tx.approval.findMany({
    where: {
      jobId,
      requestVersion: job.approvalVersion,
      status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
    },
    orderBy: { approverType: 'desc' }, // SUPERVISOR before CUSTOMER
  });
  const name =
    (await tx.user.findUnique({ where: { id: auth.userId }, select: { name: true } }))?.name ??
    null;
  const decision = to === 'COMPLETED' ? 'approved' : 'rejected';
  const supervisor = open.find((a) => a.approverType === 'SUPERVISOR');
  if (supervisor && auth.permissions.has('approval.review')) {
    return applyDecision(
      tx,
      { tenantId: auth.tenantId, actorId: auth.userId, requestId: ctx.requestId },
      supervisor,
      { decision, comment: reason ?? null, decidedByName: name },
    );
  }
  const customer = open.find((a) => a.approverType === 'CUSTOMER');
  if (!customer) throw new AppError('CONFLICT', 'There is no open approval request for this job.');
  if (!auth.permissions.has('approval.override')) {
    throw new AppError('FORBIDDEN', 'This job is waiting for the customer’s decision.');
  }
  const why = overrideReason ?? reason;
  if (!why) {
    throw new AppError('VALIDATION_ERROR', 'Deciding instead of the customer needs a reason.', [
      { field: 'overrideReason', issue: 'required' },
    ]);
  }
  return applyDecision(
    tx,
    { tenantId: auth.tenantId, actorId: auth.userId, requestId: ctx.requestId },
    customer,
    { decision, comment: null, decidedByName: name, overrideReason: why },
  );
}

// ---------------------------------------------------------------------------
// Customer links
// ---------------------------------------------------------------------------

/** POST /jobs/:id/approvals: send (or resend) the customer their approval link. */
export async function requestCustomerApproval(
  ctx: Ctx,
  jobId: string,
  input: ApprovalRequestInput,
) {
  const { auth } = ctx;
  const company =
    (await prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { name: true } }))
      ?.name ?? 'WorkProof';
  const sent = await withTenant(auth.tenantId, async (tx) => {
    const job = await tx.job.findFirst({ where: { AND: [{ id: jobId }, jobScope(auth)] } });
    if (!job) throw AppError.notFound('Job');
    if (job.status !== 'AWAITING_APPROVAL') {
      throw new AppError(
        'INVALID_TRANSITION',
        'Approval can only be requested while the job awaits approval.',
      );
    }
    const a = await tx.approval.findFirst({
      where: {
        jobId,
        approverType: 'CUSTOMER',
        requestVersion: job.approvalVersion,
        status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
      },
    });
    if (!a) throw new AppError('CONFLICT', 'This job does not need the customer’s approval.');
    let to = input.email ?? null;
    let name = input.name ?? null;
    let contactId: string | null = null;
    if (input.contactId) {
      const c = await tx.customerContact.findUnique({ where: { id: input.contactId } });
      if (!c || c.customerId !== job.customerId || !c.email) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Choose a contact of this customer with an email address.',
          [{ field: 'contactId', issue: 'contact_invalid' }],
        );
      }
      to = c.email;
      name = c.name;
      contactId = c.id;
    }
    to ??= a.approverEmail;
    if (!to) {
      throw new AppError('VALIDATION_ERROR', 'Give an email address for the customer.', [
        { field: 'email', issue: 'required' },
      ]);
    }
    await tx.approval.update({
      where: { id: a.id },
      data: {
        approverEmail: to,
        approverName: name ?? a.approverName,
        approverId: contactId ?? a.approverId,
        status: 'PENDING',
      },
    });
    const token = await newLink(tx, auth.tenantId, a.id);
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'job',
      entityId: jobId,
      action: 'approval.link_sent',
      metadata: { approvalId: a.id, requestVersion: a.requestVersion },
      requestId: ctx.requestId,
    });
    return {
      mail: linkMail(company, job, to, token),
      text: { customerId: job.customerId, text: linkText(company, job, token) },
    };
  });
  await mailer.send(sent.mail);
  await textCustomer(auth.tenantId, sent.text.customerId, sent.text.text);
  return listForJob(auth, jobId);
}

async function linkFor(token: string) {
  const link = await prisma.approvalLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link || link.usedAt || link.expiresAt < new Date()) {
    throw new AppError('NOT_FOUND', 'This approval link is invalid, already used or has expired.');
  }
  return link;
}

/** GET /approvals/link/:token: what the customer sees (customer-visible evidence only). */
export async function viewByLink(token: string) {
  const link = await linkFor(token);
  return customerView(link.tenantId, link.approvalId);
}

/**
 * What a customer sees about one approval request: the work summary and only the
 * evidence marked customer-visible. Used by the emailed link and the portal.
 */
async function customerView(tenantId: string, approvalId: string, customerId?: string) {
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { name: true, timezone: true },
  });
  return withTenant(tenantId, async (tx) => {
    const a = await tx.approval.findFirst({
      where: {
        id: approvalId,
        ...(customerId ? { approverType: 'CUSTOMER', job: { customerId } } : {}),
      },
    });
    if (!a) throw AppError.notFound('Approval');
    const job = await tx.job.findUniqueOrThrow({
      where: { id: a.jobId },
      include: {
        site: { select: { label: true, address: true } },
        customer: { select: { name: true } },
      },
    });
    const ids = Array.isArray(a.evidenceIds) ? (a.evidenceIds as string[]) : [];
    const files = await tx.evidenceFile.findMany({
      where: {
        id: { in: ids },
        status: 'AVAILABLE',
        deletedAt: null,
        visibility: 'CUSTOMER_VISIBLE',
      },
    });
    return {
      id: a.id,
      jobId: a.jobId,
      company: tenant.name,
      timeZone: tenant.timezone,
      status: a.status,
      comment: a.comment,
      decidedAt: a.decidedAt?.toISOString() ?? null,
      requestedAt: a.requestedAt.toISOString(),
      requestVersion: a.requestVersion,
      approverName: a.approverName,
      summary: a.summary,
      customer: job.customer.name,
      site: job.site,
      evidence: await Promise.all(
        files.map(async (f) => ({
          id: f.id,
          mediaType: f.mediaType,
          caption: f.caption,
          evidenceType: f.evidenceType,
          receivedAt: f.receivedAt?.toISOString() ?? null,
          url: await storage.downloadUrl(f.objectKey, {
            contentType: f.mediaType,
            fileName: f.fileName,
            ttlSeconds: 15 * 60,
          }),
        })),
      ),
    };
  });
}

/** POST /approvals/link/:token/decision: the customer's decision, then a receipt. */
export async function decideByLink(token: string, input: ApprovalDecisionInput, requestId: string) {
  const link = await linkFor(token);
  const result = await withTenant(link.tenantId, async (tx) => {
    const a = await tx.approval.findUniqueOrThrow({ where: { id: link.approvalId } });
    assertDecidable(a, input.requestVersion);
    // The link works once: claimed first, so two clicks cannot both decide.
    const claimed = await tx.approvalLink.updateMany({
      where: { id: link.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw new AppError('CONFLICT', 'This link has already been used.');
    const fx = await applyDecision(tx, { tenantId: link.tenantId, actorId: null, requestId }, a, {
      decision: input.decision,
      comment: input.comment ?? null,
      decidedByName: a.approverName ?? a.approverEmail,
    });
    const job = await tx.job.findUniqueOrThrow({ where: { id: a.jobId } });
    const decided = await tx.approval.findUniqueOrThrow({ where: { id: a.id } });
    const receipt = {
      approvalId: a.id,
      jobNumber: formatJobNumber(job.jobNumber),
      title: job.title,
      decision: input.decision,
      comment: input.comment ?? null,
      requestVersion: a.requestVersion,
      evidenceShown: Array.isArray(a.evidenceIds) ? a.evidenceIds.length : 0,
      decidedAt: decided.decidedAt!.toISOString(),
    };
    if (a.approverEmail) {
      fx.mails.push({
        to: a.approverEmail,
        subject: `Your decision on ${receipt.jobNumber} ${receipt.title}`,
        text:
          `Thank you. We recorded your decision: ${input.decision}.\n` +
          `${input.comment ? `Your comment: ${input.comment}\n` : ''}` +
          `Recorded at ${receipt.decidedAt} (reference ${receipt.approvalId}).`,
      });
    }
    return { fx, receipt };
  });
  await sendAfterCommit(link.tenantId, result.fx);
  publish(link.tenantId, { type: 'approval' });
  return result.receipt;
}

// ---------------------------------------------------------------------------
// Customer portal (F11): signed-in customers see and decide their own requests.
// ---------------------------------------------------------------------------

export interface PortalCaller {
  tenantId: string;
  customerId: string;
  userId: string;
  name: string;
}

/** The customer's approval requests (newest first), open ones included. */
export async function listForCustomer(p: PortalCaller) {
  return withTenant(p.tenantId, async (tx) => {
    const rows = await tx.approval.findMany({
      where: {
        approverType: 'CUSTOMER',
        status: { not: 'CANCELLED' },
        job: { customerId: p.customerId },
      },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    return rows.map(toApprovalDto);
  });
}

export function viewForCustomer(p: PortalCaller, approvalId: string) {
  return customerView(p.tenantId, approvalId, p.customerId);
}

/** A signed-in customer decides in the portal; any emailed link for it stops working. */
export async function decideAsCustomer(
  p: PortalCaller,
  approvalId: string,
  input: ApprovalDecisionInput,
  requestId: string,
) {
  const result = await withTenant(p.tenantId, async (tx) => {
    const a = await tx.approval.findFirst({
      where: { id: approvalId, approverType: 'CUSTOMER', job: { customerId: p.customerId } },
    });
    if (!a) throw AppError.notFound('Approval');
    assertDecidable(a, input.requestVersion);
    await tx.approvalLink.updateMany({
      where: { approvalId: a.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    const fx = await applyDecision(tx, { tenantId: p.tenantId, actorId: p.userId, requestId }, a, {
      decision: input.decision,
      comment: input.comment ?? null,
      decidedByName: p.name,
    });
    return { fx, dto: toApprovalDto(await tx.approval.findUniqueOrThrow({ where: { id: a.id } })) };
  });
  await sendAfterCommit(p.tenantId, result.fx);
  publish(p.tenantId, { type: 'approval' });
  return result.dto;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function toApprovalDto(a: ApprovalRow) {
  return {
    id: a.id,
    jobId: a.jobId,
    approverType: a.approverType,
    approverName: a.approverName,
    approverEmail: a.approverEmail,
    status: a.status,
    comment: a.comment,
    requestVersion: a.requestVersion,
    evidenceShown: Array.isArray(a.evidenceIds) ? a.evidenceIds.length : 0,
    summary: a.summary,
    linkSentAt: a.linkSentAt?.toISOString() ?? null,
    requestedAt: a.requestedAt.toISOString(),
    decidedAt: a.decidedAt?.toISOString() ?? null,
    decidedByName: a.decidedByName,
    /** Set when a manager decided instead of the approver: shown prominently. */
    overrideReason: a.overrideReason,
  };
}

export async function get(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => toApprovalDto(await loadApproval(tx, auth, id)));
}

/** A job's approval history, newest submission first. */
export async function listForJob(auth: AuthContext, jobId: string) {
  return withTenant(auth.tenantId, async (tx) => {
    const job = await tx.job.findFirst({
      where: { AND: [{ id: jobId }, jobScope(auth)] },
      select: { id: true },
    });
    if (!job) throw AppError.notFound('Job');
    const rows = await tx.approval.findMany({
      where: { jobId },
      orderBy: [{ requestVersion: 'desc' }, { approverType: 'desc' }],
    });
    return rows.map(toApprovalDto);
  });
}

/** Open requests the reviewer can act on. */
export async function listOpen(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.approval.findMany({
      where: {
        status: { in: ['PENDING', 'CLARIFICATION_REQUESTED'] },
        job: jobScope(auth),
      },
      orderBy: { requestedAt: 'asc' },
      take: 200,
    });
    return rows.map(toApprovalDto);
  });
}

export { sendAfterCommit as deliverApprovalEffects };

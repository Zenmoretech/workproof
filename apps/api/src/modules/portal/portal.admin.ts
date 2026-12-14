import { prisma, withTenant } from '@workproof/db';
import type {
  CustomerRequestReplyInput,
  CustomerRequestStatus,
  PortalInviteInput,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { hashToken, newToken } from '../../common/security/tokens';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';
import { requestDto } from './portal.service';

/**
 * The company's side of the customer portal: who may sign in for a customer
 * (invite, resend, turn off), and the requests customers send.
 */

type Ctx = { auth: AuthContext; requestId: string };

const INVITE_DAYS = 7;

type AccountRow = {
  id: string;
  email: string;
  name: string;
  status: string;
  lastSentAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
};

const accountDto = (a: AccountRow) => ({
  id: a.id,
  email: a.email,
  name: a.name,
  status: a.status,
  lastSentAt: a.lastSentAt.toISOString(),
  acceptedAt: a.acceptedAt?.toISOString() ?? null,
  createdAt: a.createdAt.toISOString(),
});

/** The customer, checked inside the company (RLS) before anything about it changes. */
async function customerIn(tenantId: string, customerId: string) {
  const c = await withTenant(tenantId, (tx) =>
    tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, anonymizedAt: true, status: true },
    }),
  );
  if (!c) throw AppError.notFound('Customer');
  return c;
}

/** GET /customers/:id/portal-accounts */
export async function listAccounts(auth: AuthContext, customerId: string) {
  await customerIn(auth.tenantId, customerId);
  const rows = await prisma.portalAccount.findMany({
    where: { tenantId: auth.tenantId, customerId },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(accountDto);
}

async function sendInvite(tenantId: string, to: { email: string; name: string }, token: string) {
  const company = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { name: true },
  });
  const link = `${env.APP_URL}/portal-invite/${token}`;
  await mailer
    .send({
      to: to.email,
      subject: `${company.name} invited you to their customer portal`,
      text:
        `Hello ${to.name},\n\n${company.name} uses WorkProof to share your jobs, ` +
        `photos of the finished work, approvals, quotes and invoices with you.\n\n` +
        `Open this link to set up your sign-in:\n${link}\n\n` +
        `The link works for ${INVITE_DAYS} days. If you were not expecting this, you can ignore it.`,
    })
    .catch(() => undefined);
}

/**
 * POST /customers/:id/portal-accounts: invite a contact. Inviting an address that
 * was turned off invites it again; an address already invited or active is refused.
 */
export async function invite(ctx: Ctx, customerId: string, input: PortalInviteInput) {
  const { auth } = ctx;
  const c = await customerIn(auth.tenantId, customerId);
  if (c.anonymizedAt || c.status !== 'ACTIVE') {
    throw new AppError('CONFLICT', 'This customer is not active.');
  }
  const existing = await prisma.portalAccount.findUnique({
    where: { tenantId_email: { tenantId: auth.tenantId, email: input.email } },
  });
  if (existing && existing.status !== 'DISABLED') {
    throw new AppError('CONFLICT', 'This email already has portal access.', [
      { field: 'email', issue: 'already_invited' },
    ]);
  }
  const member = await prisma.membership.findFirst({
    where: { tenantId: auth.tenantId, user: { email: input.email } },
    select: { id: true },
  });
  if (member) {
    throw new AppError('CONFLICT', 'This person is on your team, so they cannot be a customer.', [
      { field: 'email', issue: 'is_member' },
    ]);
  }

  const token = newToken();
  const data = {
    customerId,
    name: input.name,
    status: 'INVITED' as const,
    userId: null,
    tokenHash: hashToken(token),
    tokenExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    invitedBy: auth.userId,
    lastSentAt: new Date(),
    acceptedAt: null,
  };
  const row = existing
    ? await prisma.portalAccount.update({ where: { id: existing.id }, data })
    : await prisma.portalAccount.create({
        data: { ...data, tenantId: auth.tenantId, email: input.email },
      });
  await withTenant(auth.tenantId, (tx) =>
    recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'customer',
      entityId: customerId,
      action: 'portal.invited',
      after: { portalAccountId: row.id },
      requestId: ctx.requestId,
    }),
  );
  await sendInvite(auth.tenantId, row, token);
  return accountDto(row);
}

async function accountOf(auth: AuthContext, customerId: string, id: string) {
  const a = await prisma.portalAccount.findFirst({
    where: { id, tenantId: auth.tenantId, customerId },
  });
  if (!a) throw AppError.notFound('Portal access');
  return a;
}

/** POST /customers/:id/portal-accounts/:accountId/resend: a fresh link (the old one stops working). */
export async function resend(ctx: Ctx, customerId: string, id: string) {
  const a = await accountOf(ctx.auth, customerId, id);
  if (a.status !== 'INVITED') {
    throw new AppError('INVALID_TRANSITION', 'Only a pending invitation can be sent again.');
  }
  const token = newToken();
  const row = await prisma.portalAccount.update({
    where: { id: a.id },
    data: {
      tokenHash: hashToken(token),
      tokenExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      lastSentAt: new Date(),
    },
  });
  await sendInvite(ctx.auth.tenantId, row, token);
  return accountDto(row);
}

/** POST /customers/:id/portal-accounts/:accountId/disable: access ends at once. */
export async function disable(ctx: Ctx, customerId: string, id: string) {
  const { auth } = ctx;
  const a = await accountOf(auth, customerId, id);
  const row = await prisma.portalAccount.update({
    where: { id: a.id },
    data: { status: 'DISABLED', tokenHash: null, tokenExpiresAt: null },
  });
  await withTenant(auth.tenantId, (tx) =>
    recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'customer',
      entityId: customerId,
      action: 'portal.disabled',
      before: { status: a.status },
      after: { status: 'DISABLED', portalAccountId: a.id },
      requestId: ctx.requestId,
    }),
  );
  return accountDto(row);
}

/** GET /customer-requests: requests from all customers, open ones first. */
export function listRequests(auth: AuthContext, status?: CustomerRequestStatus) {
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.customerRequest.findMany({
      where: status ? { status } : {},
      include: { customer: { select: { id: true, name: true } } },
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });
    const sites = await tx.customerSite.findMany({
      where: { id: { in: rows.map((r) => r.siteId).filter((x): x is string => !!x) } },
      select: { id: true, label: true },
    });
    const siteName = new Map(sites.map((s) => [s.id, s.label]));
    return rows.map((r) => ({
      ...requestDto(r),
      customer: r.customer,
      site: r.siteId ? (siteName.get(r.siteId) ?? null) : null,
    }));
  });
}

/** PATCH /customer-requests/:id: reply, and close or decline. The customer sees the reply. */
export async function replyRequest(ctx: Ctx, id: string, input: CustomerRequestReplyInput) {
  const { auth } = ctx;
  const { dto, mail } = await withTenant(auth.tenantId, async (tx) => {
    const r = await tx.customerRequest.findUnique({ where: { id } });
    if (!r) throw AppError.notFound('Request');
    const response = input.response ?? null;
    if (input.status === 'DECLINED' && !response) {
      throw new AppError('VALIDATION_ERROR', 'Tell the customer why.', [
        { field: 'response', issue: 'reason_required' },
      ]);
    }
    const row = await tx.customerRequest.update({
      where: { id },
      data: {
        status: input.status,
        response,
        respondedBy: response ? auth.userId : r.respondedBy,
        respondedAt: response ? new Date() : r.respondedAt,
      },
    });
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'customer',
      entityId: r.customerId,
      action: 'request.updated',
      before: { status: r.status },
      after: { status: row.status, requestId: r.id },
      requestId: ctx.requestId,
    });
    // Tell the customer when there is a new reply.
    const account =
      response && response !== r.response && r.portalAccountId
        ? await tx.portalAccount.findUnique({ where: { id: r.portalAccountId } })
        : null;
    const company = await tx.tenant.findUniqueOrThrow({
      where: { id: auth.tenantId },
      select: { name: true },
    });
    const mail = account
      ? {
          to: account.email,
          subject: `${company.name} replied to your request: ${r.subject}`,
          text: `${response}\n\nSee all your requests: ${env.APP_URL}/portal/requests`,
        }
      : null;
    return { dto: requestDto(row), mail };
  });
  if (mail) await mailer.send(mail).catch(() => undefined);
  return dto;
}

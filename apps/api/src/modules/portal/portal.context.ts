import type { RequestHandler } from 'express';
import { prisma, withTenant } from '@workproof/db';
import { AppError } from '../../common/errors/app-error';
import { companyModules } from '../../common/middleware/require-module';

/**
 * Sets `req.portal` for the customer portal (spec §5, F11). The customer comes from
 * the signed-in user's ACTIVE portal account in the session's company, never from
 * the request, so a customer can only ever see their own records. Members of the
 * company do not pass: the portal is for customers. Must run after authenticate().
 */
export const portalContext: RequestHandler = async (req, _res, next) => {
  try {
    const s = req.session;
    if (!s) throw AppError.unauthenticated();
    if (!s.activeTenantId) throw AppError.forbidden();

    const account = await prisma.portalAccount.findFirst({
      where: { tenantId: s.activeTenantId, userId: s.userId, status: 'ACTIVE' },
      include: { tenant: { select: { status: true } } },
    });
    if (!account) throw AppError.forbidden();
    // Customers are under RLS: read inside the company.
    const customer = await withTenant(account.tenantId, (tx) =>
      tx.customer.findUnique({ where: { id: account.customerId }, select: { status: true } }),
    );
    if (account.tenant.status !== 'ACTIVE' || customer?.status !== 'ACTIVE') {
      throw new AppError('FORBIDDEN', 'This portal is not available at the moment.');
    }
    const modules = await companyModules(account.tenantId);
    if (modules && !modules.includes('portal')) {
      throw new AppError('FORBIDDEN', 'This portal is not available at the moment.');
    }

    req.portal = {
      userId: s.userId,
      sessionId: s.id,
      tenantId: account.tenantId,
      customerId: account.customerId,
      portalAccountId: account.id,
      name: s.user.name,
    };
    next();
  } catch (err) {
    next(err);
  }
};

import { Router, type Request, type Response } from 'express';
import { closeCompanySchema, updateCompanySchema } from '@workproof/shared';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { ok } from '../../common/http/response';
import { companySubscription, flagsFor } from '../platform/platform.service';
import * as c from './tenants.controller';

/** /api/v1/company — the signed-in member's company (spec F1). */
export const companyRouter = Router();

companyRouter.use(authenticate(), tenantContext);

companyRouter.get('/', requirePermission('company.read'), c.getCompany);
companyRouter.patch(
  '/',
  requirePermission('company.update'),
  validate({ body: updateCompanySchema }),
  c.updateCompany,
);
companyRouter.get('/onboarding', requirePermission('company.read'), c.getOnboarding);

// Export everything, and close the account (owners only; docs/legal/retention-schedule.md).
companyRouter.get('/export', requirePermission('company.update'), c.exportCompany);
companyRouter.get('/closure', requirePermission('company.read'), c.getClosure);
companyRouter.post(
  '/closure',
  requirePermission('company.update'),
  validate({ body: closeCompanySchema }),
  c.requestClosure,
);
companyRouter.delete('/closure', requirePermission('company.update'), c.cancelClosure);

// F16: the company's plan, limits and usage, and the feature switches turned on for it.
companyRouter.get(
  '/subscription',
  requirePermission('company.read'),
  async (req: Request, res: Response) =>
    ok(req, res, await companySubscription(req.auth!.tenantId)),
);
companyRouter.get('/features', async (req: Request, res: Response) =>
  ok(req, res, await flagsFor(req.auth!.tenantId)),
);

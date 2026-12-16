import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  featureFlagSchema,
  legalHoldSchema,
  planSchema,
  setSubscriptionSchema,
  supportAccessDecisionSchema,
  supportAccessRequestSchema,
  tenantStatusSchema,
  type PlanInput,
} from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { ok, created } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { validate } from '../../common/middleware/validate';
import * as service from './platform.service';

/**
 * Platform staff only (spec §14): the user is a platform admin AND has two-step
 * sign-in switched on. Company roles never grant any of this.
 */
const platformAdmin: RequestHandler = (req, _res, next) => {
  const u = req.session?.user;
  if (!u) return next(AppError.unauthenticated());
  if (!u.isPlatformAdmin) return next(AppError.forbidden());
  if (!u.mfaEnabledAt) {
    return next(
      new AppError('FORBIDDEN', 'Platform administrators must switch on two-step sign-in first.'),
    );
  }
  next();
};

const ctx = (req: Request) => ({ userId: req.session!.userId, requestId: String(req.id) });
const id = z.object({ id: z.string().uuid() });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;

/** /api/v1/admin (spec F16). */
export const adminRouter = Router();
adminRouter.use(authenticate(), platformAdmin);

adminRouter.get('/overview', async (req: Request, res: Response) =>
  ok(req, res, await service.overview()),
);
adminRouter.get(
  '/tenants',
  validate({ query: z.object({ q: z.string().max(100).optional() }) }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.listTenants(req.valid!.query as { q?: string })),
);
adminRouter.post(
  '/tenants/:id/suspend',
  validate({ params: id, body: tenantStatusSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.setTenantStatus(
        ctx(req),
        idOf(req),
        'SUSPENDED',
        (req.valid!.body as { reason: string }).reason,
      ),
    ),
);
adminRouter.post(
  '/tenants/:id/legal-hold',
  validate({ params: id, body: legalHoldSchema }),
  async (req: Request, res: Response) => {
    const b = req.valid!.body as { on: boolean; reason: string };
    return ok(req, res, await service.setLegalHold(ctx(req), idOf(req), b.on, b.reason));
  },
);
adminRouter.post(
  '/tenants/:id/reactivate',
  validate({ params: id, body: tenantStatusSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.setTenantStatus(
        ctx(req),
        idOf(req),
        'ACTIVE',
        (req.valid!.body as { reason: string }).reason,
      ),
    ),
);
adminRouter.put(
  '/tenants/:id/subscription',
  validate({ params: id, body: setSubscriptionSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.setSubscription(ctx(req), idOf(req), req.valid!.body as never)),
);
adminRouter.get(
  '/tenants/:id/support-view',
  validate({ params: id }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.supportView(ctx(req), idOf(req))),
);

adminRouter.get('/plans', async (req: Request, res: Response) =>
  ok(req, res, await service.listPlans()),
);
adminRouter.post('/plans', validate({ body: planSchema }), async (req: Request, res: Response) =>
  created(req, res, await service.savePlan(ctx(req), req.valid!.body as PlanInput)),
);
adminRouter.put(
  '/plans/:id',
  validate({ params: id, body: planSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.savePlan(ctx(req), req.valid!.body as PlanInput, idOf(req))),
);

adminRouter.get('/feature-flags', async (req: Request, res: Response) =>
  ok(req, res, await service.listFlags()),
);
adminRouter.put(
  '/feature-flags/:key',
  validate({
    params: z.object({ key: z.string().regex(/^[a-z][a-z0-9_.]{1,59}$/) }),
    body: featureFlagSchema,
  }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.saveFlag(
        ctx(req),
        (req.valid!.params as { key: string }).key,
        req.valid!.body as never,
      ),
    ),
);

adminRouter.get('/support-access', async (req: Request, res: Response) =>
  ok(req, res, await service.listAccess()),
);
adminRouter.post(
  '/support-access',
  validate({ body: supportAccessRequestSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.requestAccess(ctx(req), req.valid!.body as never)),
);
adminRouter.post(
  '/support-access/:id/decision',
  validate({ params: id, body: supportAccessDecisionSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.decideAccess(
        ctx(req),
        idOf(req),
        (req.valid!.body as { approve: boolean }).approve,
      ),
    ),
);
adminRouter.post(
  '/support-access/:id/revoke',
  validate({ params: id }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.revokeAccess(ctx(req), idOf(req))),
);

adminRouter.get(
  '/audit',
  validate({ query: z.object({ tenantId: z.string().uuid().optional() }) }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.platformLog(req.valid!.query as { tenantId?: string })),
);

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  automationRuleSchema,
  automationRuleUpdateSchema,
  automationRunsQuery,
  automationTestSchema,
  type AutomationRuleInput,
  type AutomationRuleUpdateInput,
  type AutomationTestInput,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requireModule } from '../../common/middleware/require-module';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './automation.service';

const id = z.object({ id: z.string().uuid() });
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;

/**
 * /api/v1/automations (spec §17 workflow automation, Release 1.2): rules,
 * their run history and a dry run. For people who manage company settings, on
 * plans with the automation module.
 */
export const automationsRouter = Router();
automationsRouter.use(
  authenticate(),
  tenantContext,
  requireModule('automation'),
  requirePermission('company.update'),
);

automationsRouter.get('/', async (req: Request, res: Response) =>
  ok(req, res, await service.list(req.auth!)),
);

automationsRouter.post(
  '/',
  validate({ body: automationRuleSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), req.valid!.body as AutomationRuleInput)),
);

automationsRouter.post(
  '/test',
  validate({ body: automationTestSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.test(req.auth!, req.valid!.body as AutomationTestInput)),
);

automationsRouter.get('/:id', validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await service.get(req.auth!, idOf(req))),
);

automationsRouter.patch(
  '/:id',
  validate({ params: id, body: automationRuleUpdateSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.update(ctx(req), idOf(req), req.valid!.body as AutomationRuleUpdateInput),
    ),
);

automationsRouter.delete('/:id', validate({ params: id }), async (req: Request, res: Response) => {
  await service.remove(ctx(req), idOf(req));
  return ok(req, res, { deleted: true });
});

automationsRouter.get(
  '/:id/runs',
  validate({ params: id, query: automationRunsQuery }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.runs(req.auth!, idOf(req), (req.valid!.query as { limit: number }).limit),
    ),
);

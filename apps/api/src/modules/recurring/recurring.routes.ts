import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  createRecurringJobSchema,
  updateRecurringJobSchema,
  type CreateRecurringJobInput,
  type UpdateRecurringJobInput,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './recurring.service';

/** /api/v1/recurring-jobs: service plans (Release 1.1). Read with job.read, change with job.create. */
export const recurringRouter = Router();

const id = z.object({ id: z.string().uuid() });
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;

recurringRouter.use(authenticate(), tenantContext);

recurringRouter.get('/', requirePermission('job.read'), async (req: Request, res: Response) =>
  ok(req, res, await service.list(req.auth!)),
);
recurringRouter.post(
  '/',
  requirePermission('job.create'),
  validate({ body: createRecurringJobSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), req.valid!.body as CreateRecurringJobInput)),
);
recurringRouter.get(
  '/:id',
  requirePermission('job.read'),
  validate({ params: id }),
  async (req: Request, res: Response) => ok(req, res, await service.get(req.auth!, idOf(req))),
);
recurringRouter.patch(
  '/:id',
  requirePermission('job.create'),
  validate({ params: id, body: updateRecurringJobSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.update(ctx(req), idOf(req), req.valid!.body as UpdateRecurringJobInput),
    ),
);

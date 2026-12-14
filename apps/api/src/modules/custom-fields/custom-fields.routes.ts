import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  customFieldCreateSchema,
  customFieldListQuery,
  customFieldUpdateSchema,
  type CustomFieldCreateInput,
  type CustomFieldEntity,
  type CustomFieldUpdateInput,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './custom-fields.service';

const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });

/**
 * /api/v1/custom-fields (spec §9): the company's own fields on jobs and customers.
 * Everyone in the company reads them (forms and detail pages show them); only
 * people who manage company settings change them.
 */
export const customFieldsRouter = Router();
customFieldsRouter.use(authenticate(), tenantContext);

customFieldsRouter.get(
  '/',
  validate({ query: customFieldListQuery }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.list(
        req.auth!,
        req.valid!.query as { entity?: CustomFieldEntity; includeArchived?: string },
      ),
    ),
);

customFieldsRouter.post(
  '/',
  requirePermission('company.update'),
  validate({ body: customFieldCreateSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), req.valid!.body as CustomFieldCreateInput)),
);

customFieldsRouter.patch(
  '/:id',
  requirePermission('company.update'),
  validate({ params: z.object({ id: z.string().uuid() }), body: customFieldUpdateSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.update(
        ctx(req),
        (req.valid!.params as { id: string }).id,
        req.valid!.body as CustomFieldUpdateInput,
      ),
    ),
);

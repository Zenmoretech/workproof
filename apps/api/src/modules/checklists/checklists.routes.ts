import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  checklistTemplateSchema,
  createJobTypeSchema,
  updateJobTypeSchema,
  type ChecklistTemplateInput,
  type CreateJobTypeInput,
  type UpdateJobTypeInput,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './checklists.service';

const id = z.object({ id: z.string().uuid() });
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;
/** Reading job types and checklists: anyone who creates, reads or configures jobs. */
const read = requirePermission('job.create', 'job.read', 'checklist.manage');
const manage = requirePermission('checklist.manage');

/** /api/v1/job-types (spec F6, §9). */
export const jobTypesRouter = Router();
jobTypesRouter.use(authenticate(), tenantContext);

jobTypesRouter.get(
  '/',
  read,
  validate({ query: z.object({ includeInactive: z.enum(['true', 'false']).optional() }) }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.listJobTypes(
        req.auth!,
        (req.valid!.query as { includeInactive?: string }).includeInactive === 'true',
      ),
    ),
);
jobTypesRouter.post(
  '/',
  manage,
  validate({ body: createJobTypeSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.createJobType(ctx(req), req.valid!.body as CreateJobTypeInput)),
);
/** Industry starter templates (Release 1.1): list them, and add one as the company's own job type. */
jobTypesRouter.get('/starters', read, async (req: Request, res: Response) =>
  ok(req, res, await service.listStarters(req.auth!)),
);
jobTypesRouter.post(
  '/starters/:key',
  manage,
  validate({ params: z.object({ key: z.string().regex(/^[a-z_]{1,60}$/) }) }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.addStarter(ctx(req), (req.valid!.params as { key: string }).key),
    ),
);
jobTypesRouter.patch(
  '/:id',
  manage,
  validate({ params: id, body: updateJobTypeSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.updateJobType(ctx(req), idOf(req), req.valid!.body as UpdateJobTypeInput),
    ),
);

/** /api/v1/checklists (spec F6): versioned checklist templates. */
export const checklistsRouter = Router();
checklistsRouter.use(authenticate(), tenantContext);

checklistsRouter.get('/', read, async (req: Request, res: Response) =>
  ok(req, res, await service.listTemplates(req.auth!)),
);
checklistsRouter.post(
  '/',
  manage,
  validate({ body: checklistTemplateSchema }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.createTemplate(ctx(req), req.valid!.body as ChecklistTemplateInput),
    ),
);
checklistsRouter.get('/:id', read, validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await service.getTemplate(req.auth!, idOf(req))),
);
/** Saves the next version; the old one stays with the jobs that use it. */
checklistsRouter.put(
  '/:id',
  manage,
  validate({ params: id, body: checklistTemplateSchema }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.saveNewVersion(ctx(req), idOf(req), req.valid!.body as ChecklistTemplateInput),
    ),
);
checklistsRouter.post(
  '/:id/archive',
  manage,
  validate({ params: id }),
  async (req: Request, res: Response) => {
    await service.archiveTemplate(ctx(req), idOf(req));
    return res.status(204).end();
  },
);

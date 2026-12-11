import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  createProjectSchema,
  projectListQuery,
  updateProjectSchema,
  type CreateProjectInput,
  type UpdateProjectInput,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { requireModule } from '../../common/middleware/require-module';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './projects.service';

/** /api/v1/projects (spec §5 /app/projects): read with job.read, change with job.create/job.update. */
export const projectsRouter = Router();

const id = z.object({ id: z.string().uuid() });
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;

projectsRouter.use(authenticate(), tenantContext, requireModule('projects'));

projectsRouter.get(
  '/',
  requirePermission('job.read'),
  validate({ query: projectListQuery }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.list(req.auth!, req.valid!.query as z.infer<typeof projectListQuery>),
    ),
);
projectsRouter.post(
  '/',
  requirePermission('job.create'),
  validate({ body: createProjectSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), req.valid!.body as CreateProjectInput)),
);
projectsRouter.get(
  '/:id',
  requirePermission('job.read'),
  validate({ params: id }),
  async (req: Request, res: Response) => ok(req, res, await service.get(req.auth!, idOf(req))),
);
projectsRouter.patch(
  '/:id',
  requirePermission('job.update'),
  validate({ params: id, body: updateProjectSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.update(ctx(req), idOf(req), req.valid!.body as UpdateProjectInput)),
);

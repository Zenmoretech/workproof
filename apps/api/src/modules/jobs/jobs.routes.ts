import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  approvalRequestSchema,
  assignmentSchema,
  type ApprovalRequestInput,
  checklistAnswerSchema,
  createCommentSchema,
  createJobSchema,
  createTaskSchema,
  jobListQuery,
  timelineQuery,
  transitionSchema,
  updateJobSchema,
  updateTaskSchema,
  type AssignmentInput,
  type ChecklistAnswerInput,
  type CreateJobInput,
  type JobListQuery,
  type TimelineQuery,
  type TransitionInput,
  type UpdateJobInput,
  type UpdateTaskInput,
} from '@workproof/shared';
import { paginated } from '../../common/http/pagination';
import { created, ok } from '../../common/http/response';
import { idempotency } from '../../common/idempotency/idempotency';
import { PrismaIdempotencyStore } from '../../common/idempotency/store';
import { authenticate } from '../../common/middleware/authenticate';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as approvals from '../approvals/approvals.service';
import { evidenceRouter } from '../evidence/evidence.routes';
import { publishOnSuccess } from '../events/events';
import * as service from './jobs.service';

/**
 * /api/v1/jobs (spec F5, F6 checklist answers, F10 evidence under /jobs/:id/evidence).
 * Seeing a job is decided per job (assigned staff see only their own, AC-04);
 * moves are checked against the state machine and the actor (spec §7).
 */
export const jobsRouter = Router();

const id = z.object({ id: z.string().uuid() });
const taskParams = id.extend({ taskId: z.string().uuid() });
const itemParams = id.extend({ itemId: z.string().uuid() });
const read = requirePermission('job.read', 'job.read_assigned');
/**
 * Field updates may be replayed by the staff app's offline queue: with an
 * Idempotency-Key the second delivery returns the first result instead of acting twice.
 */
const replaySafe = idempotency({ store: new PrismaIdempotencyStore(), required: false });

const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const params = (req: Request) =>
  req.valid!.params as { id: string; taskId?: string; itemId?: string };
const body = <T>(req: Request) => req.valid!.body as T;

jobsRouter.use(authenticate(), tenantContext, publishOnSuccess('job'));

jobsRouter.get('/', read, validate({ query: jobListQuery }), async (req: Request, res: Response) =>
  paginated(req, res, await service.list(req.auth!, req.valid!.query as JobListQuery)),
);
jobsRouter.post(
  '/',
  requirePermission('job.create'),
  validate({ body: createJobSchema }),
  async (req: Request, res: Response) =>
    created(req, res, await service.create(ctx(req), body<CreateJobInput>(req))),
);

// Copy a job into a new draft (spec §6.4).
jobsRouter.post(
  '/:id/duplicate',
  requirePermission('job.create'),
  validate({ params: id }),
  async (req: Request, res: Response) =>
    created(req, res, await service.duplicate(ctx(req), params(req).id)),
);

jobsRouter.get('/:id', read, validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await service.get(req.auth!, params(req).id)),
);
jobsRouter.patch(
  '/:id',
  requirePermission('job.update'),
  validate({ params: id, body: updateJobSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.update(ctx(req), params(req).id, body<UpdateJobInput>(req))),
);

jobsRouter.post(
  '/:id/assignments',
  requirePermission('job.assign'),
  validate({ params: id, body: assignmentSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.setAssignees(ctx(req), params(req).id, body<AssignmentInput>(req))),
);

jobsRouter.post(
  '/:id/transitions',
  read,
  validate({ params: id, body: transitionSchema }),
  replaySafe,
  async (req: Request, res: Response) =>
    ok(req, res, await service.transition(ctx(req), params(req).id, body<TransitionInput>(req))),
);

jobsRouter.get(
  '/:id/activity',
  read,
  validate({ params: id, query: timelineQuery }),
  async (req: Request, res: Response) =>
    paginated(
      req,
      res,
      await service.activity(req.auth!, params(req).id, req.valid!.query as TimelineQuery),
    ),
);

jobsRouter.post(
  '/:id/tasks',
  requirePermission('job.update'),
  validate({ params: id, body: createTaskSchema }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.addTask(
        ctx(req),
        params(req).id,
        body<{ title: string; required?: boolean }>(req),
      ),
    ),
);
jobsRouter.patch(
  '/:id/tasks/:taskId',
  read,
  validate({ params: taskParams, body: updateTaskSchema }),
  replaySafe,
  async (req: Request, res: Response) => {
    const p = params(req);
    return ok(
      req,
      res,
      await service.updateTask(ctx(req), p.id, p.taskId!, body<UpdateTaskInput>(req)),
    );
  },
);

jobsRouter.get(
  '/:id/comments',
  read,
  validate({ params: id }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.listComments(req.auth!, params(req).id)),
);
jobsRouter.post(
  '/:id/comments',
  read,
  validate({ params: id, body: createCommentSchema }),
  replaySafe,
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.addComment(
        ctx(req),
        params(req).id,
        body<{ body: string; kind: 'COMMENT' | 'ISSUE' }>(req),
      ),
    ),
);

jobsRouter.get(
  '/:id/checklist',
  read,
  validate({ params: id }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.checklist(req.auth!, params(req).id)),
);
jobsRouter.put(
  '/:id/checklist/:itemId',
  read,
  validate({ params: itemParams, body: checklistAnswerSchema }),
  replaySafe,
  async (req: Request, res: Response) => {
    const p = params(req);
    return ok(
      req,
      res,
      await service.answer(ctx(req), p.id, p.itemId!, body<ChecklistAnswerInput>(req)),
    );
  },
);

// F11: submit for review, approval history, and the customer's approval link.
jobsRouter.post(
  '/:id/submit',
  read,
  validate({
    params: id,
    body: z.object({ overrideReason: z.string().trim().min(3).max(1000).optional() }),
  }),
  replaySafe,
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.submit(
        ctx(req),
        params(req).id,
        (req.valid!.body as { overrideReason?: string }).overrideReason,
      ),
    ),
);
jobsRouter.get(
  '/:id/approvals',
  read,
  validate({ params: id }),
  async (req: Request, res: Response) =>
    ok(req, res, await approvals.listForJob(req.auth!, params(req).id)),
);
jobsRouter.post(
  '/:id/approvals',
  requirePermission('approval.request'),
  validate({ params: id, body: approvalRequestSchema }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await approvals.requestCustomerApproval(
        ctx(req),
        params(req).id,
        req.valid!.body as ApprovalRequestInput,
      ),
    ),
);

jobsRouter.use('/:id/evidence', evidenceRouter);

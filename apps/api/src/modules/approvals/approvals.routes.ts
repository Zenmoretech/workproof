import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  approvalDecisionSchema,
  approvalOverrideSchema,
  type ApprovalDecisionInput,
  type ApprovalOverrideInput,
} from '@workproof/shared';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { publishOnSuccess } from '../events/events';
import * as service from './approvals.service';

/**
 * /api/v1/approvals (spec F11).
 * - /link/:token: the customer's one-time link, no account needed (open decision
 *   §25 settled for the MVP as secure links). Rate-limited by address.
 * - the rest: signed-in reviewers and managers.
 */
export const approvalsRouter = Router();

const token = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/) });
const id = z.object({ id: z.string().uuid() });
const linkLimit = rateLimit({ name: 'approval-link', ...limit(RATE_LIMITS.publicLink), store });
const tokenOf = (req: Request) => (req.valid!.params as { token: string }).token;
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });

approvalsRouter.get(
  '/link/:token',
  linkLimit,
  validate({ params: token }),
  async (req: Request, res: Response) => ok(req, res, await service.viewByLink(tokenOf(req))),
);
approvalsRouter.post(
  '/link/:token/decision',
  linkLimit,
  validate({ params: token, body: approvalDecisionSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.decideByLink(
        tokenOf(req),
        req.valid!.body as ApprovalDecisionInput,
        String(req.id),
      ),
    ),
);

approvalsRouter.use(authenticate(), tenantContext, publishOnSuccess('approval'));

approvalsRouter.get(
  '/',
  requirePermission('approval.review', 'approval.override'),
  async (req: Request, res: Response) => ok(req, res, await service.listOpen(req.auth!)),
);
approvalsRouter.get(
  '/:id',
  requirePermission('approval.review', 'approval.override', 'job.read'),
  validate({ params: id }),
  async (req: Request, res: Response) => ok(req, res, await service.get(req.auth!, idOf(req))),
);
approvalsRouter.post(
  '/:id/decision',
  requirePermission('approval.review'),
  validate({ params: id, body: approvalDecisionSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.decide(ctx(req), idOf(req), req.valid!.body as ApprovalDecisionInput),
    ),
);
approvalsRouter.post(
  '/:id/override',
  requirePermission('approval.override'),
  validate({ params: id, body: approvalOverrideSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.override(ctx(req), idOf(req), req.valid!.body as ApprovalOverrideInput),
    ),
);

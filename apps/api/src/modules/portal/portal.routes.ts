import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  acceptInvitationSchema,
  approvalDecisionSchema,
  customerRequestListQuery,
  customerRequestReplySchema,
  customerRequestSchema,
  portalQuoteDecisionSchema,
  type ApprovalDecisionInput,
  type CustomerRequestInput,
  type CustomerRequestReplyInput,
  type CustomerRequestStatus,
} from '@workproof/shared';
import { created, ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { requireModule } from '../../common/middleware/require-module';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { langOf, pdfQuery, sendPdf } from '../../common/pdf/send';
import * as approvals from '../approvals/approvals.service';
import * as invoices from '../invoices/invoices.service';
import * as auth from '../auth/auth.controller';
import * as admin from './portal.admin';
import { portalContext } from './portal.context';
import * as service from './portal.service';

const id = z.object({ id: z.string().uuid() });
const idOf = (req: Request) => (req.valid!.params as { id: string }).id;
const tokenBody = z.object({ token: z.string().min(20).max(200) });

/** /api/v1/portal: the signed-in customer's own records (spec §5, F11). */
export const portalRouter = Router();
portalRouter.use(authenticate(), portalContext);

portalRouter.get('/summary', async (req: Request, res: Response) =>
  ok(req, res, await service.summary(req.portal!)),
);
portalRouter.get('/jobs', async (req: Request, res: Response) =>
  ok(req, res, await service.listJobs(req.portal!)),
);
portalRouter.get('/jobs/:id', validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await service.getJob(req.portal!, idOf(req))),
);
portalRouter.get('/approvals', async (req: Request, res: Response) =>
  ok(req, res, await approvals.listForCustomer(req.portal!)),
);
portalRouter.get('/approvals/:id', validate({ params: id }), async (req: Request, res: Response) =>
  ok(req, res, await approvals.viewForCustomer(req.portal!, idOf(req))),
);
portalRouter.post(
  '/approvals/:id/decision',
  validate({ params: id, body: approvalDecisionSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await approvals.decideAsCustomer(
        req.portal!,
        idOf(req),
        req.valid!.body as ApprovalDecisionInput,
        String(req.id),
      ),
    ),
);
portalRouter.get('/quotes', async (req: Request, res: Response) =>
  ok(req, res, await service.listQuotes(req.portal!)),
);
for (const decision of ['accept', 'reject'] as const) {
  portalRouter.post(
    `/quotes/:id/${decision}`,
    validate({ params: id, body: portalQuoteDecisionSchema }),
    async (req: Request, res: Response) =>
      ok(
        req,
        res,
        await service.decideQuote(
          req.portal!,
          idOf(req),
          decision,
          (req.valid!.body as { note?: string | null }).note ?? null,
          String(req.id),
        ),
      ),
  );
}
portalRouter.get('/invoices', async (req: Request, res: Response) =>
  ok(req, res, await service.listInvoices(req.portal!)),
);
/** One of the customer's own invoices as a PDF (spec §5 "downloadable document"). */
portalRouter.get(
  '/invoices/:id/pdf',
  validate({ params: z.object({ id: z.string().uuid() }), query: pdfQuery }),
  async (req: Request, res: Response) =>
    sendPdf(
      res,
      await invoices.pdf(
        { tenantId: req.portal!.tenantId, customerId: req.portal!.customerId },
        (req.valid!.params as { id: string }).id,
        langOf(req),
      ),
    ),
);
portalRouter.get('/payments', async (req: Request, res: Response) =>
  ok(req, res, await service.listPayments(req.portal!)),
);
portalRouter.get('/sites', async (req: Request, res: Response) =>
  ok(req, res, await service.listSites(req.portal!)),
);
portalRouter.get('/requests', async (req: Request, res: Response) =>
  ok(req, res, await service.listRequests(req.portal!)),
);
portalRouter.post(
  '/requests',
  rateLimit({ name: 'portal-request', ...limit({ max: 30, windowMs: 60 * 60_000 }), store }),
  validate({ body: customerRequestSchema }),
  async (req: Request, res: Response) =>
    created(
      req,
      res,
      await service.createRequest(
        req.portal!,
        req.valid!.body as CustomerRequestInput,
        String(req.id),
      ),
    ),
);

/** /api/v1/portal-invitations: look up and accept an emailed portal invitation (public). */
export const portalInvitationsRouter = Router();
const publicLinkLimit = rateLimit({
  name: 'portal-invitation',
  ...limit(RATE_LIMITS.publicLink),
  store,
});
portalInvitationsRouter.post(
  '/lookup',
  publicLinkLimit,
  validate({ body: tokenBody }),
  auth.lookupPortalInvitation,
);
portalInvitationsRouter.post(
  '/accept',
  publicLinkLimit,
  validate({ body: acceptInvitationSchema }),
  auth.acceptPortalInvitation,
);

/** /api/v1/customer-requests: requests customers sent from the portal (company side). */
export const customerRequestsRouter = Router();
customerRequestsRouter.use(authenticate(), tenantContext, requireModule('portal'));
customerRequestsRouter.get(
  '/',
  requirePermission('customer.read'),
  validate({ query: customerRequestListQuery }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await admin.listRequests(
        req.auth!,
        (req.valid!.query as { status?: CustomerRequestStatus }).status,
      ),
    ),
);
customerRequestsRouter.patch(
  '/:id',
  requirePermission('customer.update'),
  validate({ params: id, body: customerRequestReplySchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await admin.replyRequest(
        { auth: req.auth!, requestId: String(req.id) },
        idOf(req),
        req.valid!.body as CustomerRequestReplyInput,
      ),
    ),
);

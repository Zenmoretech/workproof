import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  connectIntegrationSchema,
  integrationTestSchema,
  INTEGRATION_KEYS,
  type IntegrationKey,
} from '@workproof/shared';
import { ok } from '../../common/http/response';
import { authenticate, requireVerifiedEmail } from '../../common/middleware/authenticate';
import { rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './integrations.service';

/**
 * /api/v1/integrations (spec F14). The webhook route is for providers (no session;
 * signed instead); the rest is the company's settings page (company.update).
 */
export const integrationsRouter = Router();

const provider = z.object({
  provider: z.enum(INTEGRATION_KEYS as [IntegrationKey, ...IntegrationKey[]]),
});
const hookLimit = rateLimit({ name: 'webhook', ...limit({ max: 600, windowMs: 60_000 }), store });

integrationsRouter.post(
  '/webhooks/:provider/:tenantId',
  hookLimit,
  // PayHere posts a form; JSON providers are read by the app-wide parser.
  express.urlencoded({ extended: false, limit: '100kb' }),
  validate({ params: provider.extend({ tenantId: z.string().uuid() }) }),
  async (req: Request, res: Response) => {
    const p = req.valid!.params as { provider: IntegrationKey; tenantId: string };
    const result = await service.receiveWebhook({
      provider: p.provider,
      tenantId: p.tenantId,
      rawBody: req.rawBody,
      body: req.body,
      signature:
        (p.provider === 'stripe'
          ? req.header('stripe-signature')
          : req.header('x-workproof-signature')) ?? undefined,
      timestamp: req.header('x-workproof-timestamp') ?? undefined,
    });
    return ok(req, res, result);
  },
);

integrationsRouter.use(authenticate(), tenantContext);

const manage = requirePermission('company.update');
const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const providerOf = (req: Request) => (req.valid!.params as { provider: IntegrationKey }).provider;

integrationsRouter.get('/', manage, async (req: Request, res: Response) =>
  ok(req, res, await service.list(req.auth!)),
);
integrationsRouter.put(
  '/:provider',
  manage,
  requireVerifiedEmail,
  validate({ params: provider, body: connectIntegrationSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.connect(
        ctx(req),
        providerOf(req),
        (req.valid!.body as { values: Record<string, string> }).values,
      ),
    ),
);
integrationsRouter.post(
  '/:provider/disconnect',
  manage,
  validate({ params: provider }),
  async (req: Request, res: Response) =>
    ok(req, res, await service.disconnect(ctx(req), providerOf(req))),
);
integrationsRouter.post(
  '/:provider/test',
  manage,
  validate({ params: provider, body: integrationTestSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.tryConnection(
        ctx(req),
        providerOf(req),
        (req.valid!.body as { to?: string }).to,
      ),
    ),
);

import { Router, type Request, type Response } from 'express';
import {
  aiAnomalyQuery,
  aiAskSchema,
  aiDispatchSchema,
  aiJobDraftSchema,
  aiQuoteSuggestSchema,
  aiReportSummarySchema,
  aiSettingsSchema,
  type AiFeature,
} from '@workproof/shared';
import { z } from 'zod';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { requirePermission } from '../../common/middleware/require-permission';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import { anomalies } from './anomalies';
import { ask } from './ask';
import { jobDraft, quoteSuggest, reportSummary } from './ai.service';
import { getSettings, updateSettings } from './ai.settings';
import { dispatchSuggestion } from './dispatch';
import { photoCheck } from './photo-check';

/**
 * /api/v1/ai (spec F15, §16): draft-only assistance. Each feature is switched on
 * per company; the ones that call a model also need the company's own AI key.
 * Nothing here saves, sends or changes anything except the settings.
 */
export const aiRouter = Router();
aiRouter.use(authenticate(), tenantContext);

const aiLimit = rateLimit({
  name: 'ai',
  ...limit(RATE_LIMITS.ai),
  key: (req) => `${req.auth?.tenantId}:${req.auth?.userId}`,
  store,
});
const body = <T>(req: Request) => req.valid!.body as T;

aiRouter.get('/settings', async (req: Request, res: Response) =>
  ok(req, res, await getSettings(req.auth!)),
);
aiRouter.put(
  '/settings',
  requirePermission('company.update'),
  validate({ body: aiSettingsSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await updateSettings(
        { auth: req.auth!, requestId: String(req.id) },
        body<{ features: AiFeature[] }>(req).features,
      ),
    ),
);

aiRouter.post(
  '/report-summary',
  requirePermission('report.read'),
  aiLimit,
  validate({ body: aiReportSummarySchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await reportSummary(req.auth!, body<{ from: string; to: string }>(req))),
);
aiRouter.post(
  '/job-draft',
  requirePermission('job.create'),
  aiLimit,
  validate({ body: aiJobDraftSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await jobDraft(req.auth!, body<{ text: string }>(req).text)),
);
aiRouter.post(
  '/quote-suggestion',
  requirePermission('quote.create'),
  aiLimit,
  validate({ body: aiQuoteSuggestSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await quoteSuggest(req.auth!, body<{ text: string }>(req).text)),
);
aiRouter.post(
  '/jobs/:jobId/evidence/:evidenceId/check',
  requirePermission('evidence.read'),
  aiLimit,
  validate({ params: z.object({ jobId: z.string().uuid(), evidenceId: z.string().uuid() }) }),
  async (req: Request, res: Response) => {
    const p = req.valid!.params as { jobId: string; evidenceId: string };
    ok(req, res, await photoCheck(req.auth!, p.jobId, p.evidenceId));
  },
);
aiRouter.post(
  '/ask',
  aiLimit,
  validate({ body: aiAskSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await ask(req.auth!, body<{ question: string }>(req).question)),
);
aiRouter.post(
  '/dispatch-suggestion',
  requirePermission('job.assign'),
  validate({ body: aiDispatchSchema }),
  async (req: Request, res: Response) =>
    ok(req, res, await dispatchSuggestion(req.auth!, body<{ jobId: string }>(req).jobId)),
);
aiRouter.get(
  '/anomalies',
  requirePermission('report.read'),
  validate({ query: aiAnomalyQuery }),
  async (req: Request, res: Response) =>
    ok(req, res, await anomalies(req.auth!, req.valid!.query as { from: string; to: string })),
);

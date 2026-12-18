import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ok } from '../../common/http/response';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { validate } from '../../common/middleware/validate';
import { langOf, pdfQuery, sendPdf } from '../../common/pdf/send';
import * as service from './online-payments.service';

/**
 * /api/v1/pay (spec F14 "Payments"): an invoice's pay address. No account: the
 * signed token is the key. Rate-limited by address like approval links.
 */
export const payRouter = Router();

const token = z.object({ token: z.string().min(90).max(100) });
const payLimit = rateLimit({ name: 'pay-link', ...limit(RATE_LIMITS.publicLink), store });
const tokenOf = (req: Request) => (req.valid!.params as { token: string }).token;

payRouter.get(
  '/:token',
  payLimit,
  validate({ params: token }),
  async (req: Request, res: Response) => ok(req, res, await service.view(tokenOf(req))),
);
/** The invoice behind a pay link as a PDF, for customers without a portal account. */
payRouter.get(
  '/:token/pdf',
  payLimit,
  validate({ params: token, query: pdfQuery }),
  async (req: Request, res: Response) => sendPdf(res, await service.pdf(tokenOf(req), langOf(req))),
);
payRouter.post(
  '/:token/checkout',
  payLimit,
  validate({ params: token }),
  async (req: Request, res: Response) => ok(req, res, await service.start(tokenOf(req))),
);

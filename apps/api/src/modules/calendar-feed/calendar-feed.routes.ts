import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './calendar-feed.service';

/**
 * /api/v1/calendar-feeds (spec F14 "Calendar"). /me manages the signed-in
 * person's own feed; /<token>.ics is what calendar apps fetch (no session: the
 * secret address is the key).
 */
export const calendarFeedsRouter = Router();

const ctx = (req: Request) => ({ auth: req.auth!, requestId: String(req.id) });
const signedIn = [authenticate(), tenantContext];

calendarFeedsRouter.get('/me', ...signedIn, async (req: Request, res: Response) =>
  ok(req, res, await service.status(req.auth!)),
);
calendarFeedsRouter.post('/me', ...signedIn, async (req: Request, res: Response) =>
  ok(req, res, await service.create(ctx(req))),
);
calendarFeedsRouter.delete('/me', ...signedIn, async (req: Request, res: Response) =>
  ok(req, res, await service.remove(ctx(req))),
);

const feedLimit = rateLimit({ name: 'calendar-feed', ...limit(RATE_LIMITS.publicLink), store });
calendarFeedsRouter.get(
  '/:file',
  feedLimit,
  validate({ params: z.object({ file: z.string().regex(/^[A-Za-z0-9_-]{40,60}\.ics$/) }) }),
  async (req: Request, res: Response) => {
    const file = (req.valid!.params as { file: string }).file;
    const body = await service.feed(file.slice(0, -4));
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', 'inline; filename="workproof.ics"');
    return res.send(body);
  },
);

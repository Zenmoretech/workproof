import { Router, type Request, type Response } from 'express';
import { timeQuery, type TimeQuery } from '@workproof/shared';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './time.service';

/** /api/v1/time — the signed-in person's own worked time (Staff PWA "Time"). */
export const timeRouter = Router();

timeRouter.use(authenticate(), tenantContext);

timeRouter.get('/', validate({ query: timeQuery }), async (req: Request, res: Response) =>
  ok(req, res, await service.myTime(req.auth!, req.valid!.query as TimeQuery)),
);

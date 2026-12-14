import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  notificationListQuery,
  notificationPreferencesSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  type NotificationPreferencesInput,
  type PushSubscriptionInput,
} from '@workproof/shared';
import { paginated } from '../../common/http/pagination';
import { ok } from '../../common/http/response';
import { authenticate } from '../../common/middleware/authenticate';
import { tenantContext } from '../../common/middleware/tenant-context';
import { validate } from '../../common/middleware/validate';
import * as service from './notifications.service';

/**
 * /api/v1/notifications (spec F9): the signed-in person's own in-app messages
 * and their notification settings. Nobody can read anyone else's.
 */
export const notificationsRouter = Router();

const id = z.object({ id: z.string().uuid() });

notificationsRouter.use(authenticate(), tenantContext);

notificationsRouter.get(
  '/',
  validate({ query: notificationListQuery }),
  async (req: Request, res: Response) => {
    const q = req.valid!.query as { unread?: string; cursor?: string; limit: number };
    return paginated(req, res, await service.listMine(req.auth!, q));
  },
);

notificationsRouter.get('/unread-count', async (req: Request, res: Response) =>
  ok(req, res, { count: await service.unreadCount(req.auth!) }),
);

notificationsRouter.post('/read-all', async (req: Request, res: Response) =>
  ok(req, res, await service.markAllRead(req.auth!)),
);

notificationsRouter.get('/preferences', async (req: Request, res: Response) =>
  ok(req, res, await service.preferences(req.auth!)),
);

notificationsRouter.put(
  '/preferences',
  validate({ body: notificationPreferencesSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.savePreferences(req.auth!, req.valid!.body as NotificationPreferencesInput),
    ),
);

// Phone and browser alerts (spec §17 push channel): this person's own devices.
notificationsRouter.get('/push', async (req: Request, res: Response) =>
  ok(req, res, await service.pushSettings(req.auth!)),
);

notificationsRouter.post(
  '/push/subscriptions',
  validate({ body: pushSubscriptionSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.subscribePush(
        req.auth!,
        req.valid!.body as PushSubscriptionInput,
        req.get('user-agent'),
      ),
    ),
);

notificationsRouter.delete(
  '/push/subscriptions',
  validate({ body: pushUnsubscribeSchema }),
  async (req: Request, res: Response) =>
    ok(
      req,
      res,
      await service.unsubscribePush(req.auth!, (req.valid!.body as { endpoint: string }).endpoint),
    ),
);

notificationsRouter.post('/push/test', async (req: Request, res: Response) =>
  ok(req, res, await service.sendTestPush(req.auth!)),
);

notificationsRouter.post(
  '/:id/read',
  validate({ params: id }),
  async (req: Request, res: Response) => {
    await service.markRead(req.auth!, (req.valid!.params as { id: string }).id);
    return res.status(204).end();
  },
);

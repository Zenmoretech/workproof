import { EventEmitter } from 'node:events';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate } from '../../common/middleware/authenticate';
import { tenantContext } from '../../common/middleware/tenant-context';

/**
 * Live updates (spec §11 "Realtime: job status and dispatch updates") with
 * server-sent events. A change publishes only a type and an id to the people of
 * the same company; their page then re-reads the record through the normal,
 * permission-checked API, so no data travels over this channel.
 *
 * One process keeps its own subscribers. With several API servers behind a load
 * balancer, swap this hub for Redis pub/sub (the queue's Redis already exists).
 */
export interface LiveEvent {
  type: 'job' | 'jobs' | 'approval';
  id?: string;
}

const hub = new EventEmitter();
hub.setMaxListeners(0);

export function publish(tenantId: string, event: LiveEvent) {
  hub.emit(tenantId, event);
}

/**
 * Publishes after a successful change (POST/PATCH/PUT/DELETE with a 2xx answer),
 * so subscribers never re-read before the change is saved.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mounted with router.use(): the record id is the first path segment, when there is one. */
export function publishOnSuccess(type: LiveEvent['type']) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const first = req.path.split('/')[1] ?? '';
      const id = UUID.test(first) ? first : undefined;
      res.on('finish', () => {
        if (res.statusCode < 300 && req.auth) {
          publish(req.auth.tenantId, id ? { type, id } : { type: 'jobs' });
        }
      });
    }
    next();
  };
}

export const eventsRouter = Router();

eventsRouter.get('/', authenticate(), tenantContext, (req: Request, res: Response) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Tell proxies (nginx) not to buffer the stream.
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 5000\n\n');
  const tenantId = req.auth!.tenantId;
  const send = (e: LiveEvent) => res.write(`event: change\ndata: ${JSON.stringify(e)}\n\n`);
  hub.on(tenantId, send);
  // A comment every 25 seconds keeps idle connections open through proxies.
  const beat = setInterval(() => res.write(': ping\n\n'), 25_000);
  beat.unref();
  req.on('close', () => {
    clearInterval(beat);
    hub.off(tenantId, send);
  });
});

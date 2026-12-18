import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFoundHandler } from './common/errors/error-handler';
import { logger, maskUrlTokens } from './common/logger';
import { metricsEndpoint, recordMetrics } from './common/metrics';
import { queueGauges } from './common/queue-gauges';
import { csrfOriginCheck } from './common/middleware/csrf';
import { requestId } from './common/middleware/request-id';
import { env } from './config/env';
import { apiRouter } from './routes';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  app.use(recordMetrics);
  // Monitoring (spec §20): exists only when METRICS_TOKEN is set; wrong token = 404.
  if (env.METRICS_TOKEN) app.get('/metrics', metricsEndpoint(env.METRICS_TOKEN, queueGauges));
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      // Links that are their own key (approval, pay, calendar, invitation) never reach the logs.
      serializers: {
        req: (req: { url?: string }) => ({ ...req, url: maskUrlTokens(req.url) }),
      },
      // spec §20: every request log carries request, tenant and actor ids.
      customProps: (req) => ({
        requestId: req.id,
        tenantId: req.auth?.tenantId,
        actorId: req.auth?.userId,
      }),
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    }),
  );
  // spec §19 security headers. HSTS only matters behind HTTPS (staging/production).
  app.use(
    helmet({
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );
  app.use(cors({ origin: env.APP_URL, credentials: true }));
  app.use(
    express.json({
      limit: '1mb',
      // Signed provider webhooks are checked against the exact bytes received (spec §15).
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  app.use(csrfOriginCheck([env.APP_URL]));

  app.use('/api/v1', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

import { createServer } from 'node:http';
import { prisma } from '@workproof/db';
import { startBackgroundTasks } from './background';
import { watchProcessErrors } from './common/error-reporting';
import { logger } from './common/logger';
import { metricsFor } from './common/metrics';
import { queueGauges } from './common/queue-gauges';
import { env } from './config/env';
import { runAutomations } from './modules/automation/automation.engine';
import { runSweeps } from './modules/notifications/sweep';
import { runRetention } from './modules/retention/retention.service';

/**
 * The background worker (spec §20 "background worker service for notifications,
 * reports, thumbnails and integrations"): the same timed work the API can run,
 * in its own process, so API servers only answer requests. Start it with
 * `node dist/worker.js` and set BACKGROUND_TASKS=off on every API server.
 * It needs the same environment variables as the API. It does not need Redis.
 *
 * WORKER_PORT (optional) opens GET /health for the host's health check and,
 * with METRICS_TOKEN, GET /metrics.
 */
watchProcessErrors();
const timers = startBackgroundTasks();
// Run everything once shortly after start, so restarts never delay the hourly work.
const firstRun = setTimeout(() => {
  void runSweeps();
  void runAutomations();
  void runRetention();
}, 10_000);
// The task timers do not keep a process alive on their own (they are unref'd for the API).
const keepAlive = setInterval(() => undefined, 60_000);
logger.info('Worker started: sweeps, automation rules and retention');

const server = env.WORKER_PORT
  ? createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', uptime: Math.round(process.uptime()) }));
        return;
      }
      if (req.method === 'GET' && req.url === '/metrics' && env.METRICS_TOKEN) {
        void metricsFor(env.METRICS_TOKEN, req.headers.authorization, queueGauges).then((body) => {
          if (body === null) res.writeHead(404).end();
          else res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' }).end(body);
        });
        return;
      }
      res.writeHead(404).end();
    }).listen(env.WORKER_PORT, () =>
      logger.info({ port: env.WORKER_PORT }, 'Worker health check listening'),
    )
  : null;

function shutdown(signal: string) {
  logger.info({ signal }, 'Stopping worker');
  for (const t of timers) clearInterval(t);
  clearTimeout(firstRun);
  clearInterval(keepAlive);
  server?.close();
  // Give a run in progress a moment to finish its current step.
  setTimeout(async () => {
    await prisma.$disconnect();
    process.exit(0);
  }, 2_000);
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

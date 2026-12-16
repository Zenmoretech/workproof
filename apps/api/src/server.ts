import { prisma } from '@workproof/db';
import { createApp } from './app';
import { logger } from './common/logger';
import { env } from './config/env';
import { startAutomations } from './modules/automation/automation.engine';
import { startSweeps } from './modules/notifications/sweep';
import { startRetention } from './modules/retention/retention.service';

const server = createApp().listen(env.API_PORT, () => {
  logger.info(`API listening on http://localhost:${env.API_PORT}/api/v1`);
});

// Bound slow or stuck clients so they cannot hold connections open (spec §18-19).
// Uploads go straight to object storage via signed URLs, so 30 s is ample here.
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
// Longer than a typical load balancer's idle timeout (60 s) to avoid 502s on reuse.
server.keepAliveTimeout = 65_000;

if (env.BACKGROUND_TASKS === 'on') {
  // Overdue-job notifications and delivery retries (spec §17).
  startSweeps();
  // Workflow automation rules (spec §17): new events are picked up every few seconds.
  startAutomations();
  // Retention (docs/legal/retention-schedule.md): deleted files, old rows, closed accounts.
  startRetention();
}

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

import { prisma } from '@workproof/db';
import { createApp } from './app';
import { startBackgroundTasks } from './background';
import { watchProcessErrors } from './common/error-reporting';
import { logger } from './common/logger';
import { env } from './config/env';

watchProcessErrors();

const server = createApp().listen(env.API_PORT, () => {
  logger.info(`API listening on http://localhost:${env.API_PORT}/api/v1`);
});

// Bound slow or stuck clients so they cannot hold connections open (spec §18-19).
// Uploads go straight to object storage via signed URLs, so 30 s is ample here.
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
// Longer than a typical load balancer's idle timeout (60 s) to avoid 502s on reuse.
server.keepAliveTimeout = 65_000;

// Timed work runs here unless the separate worker (src/worker.ts) does it.
if (env.BACKGROUND_TASKS === 'on') startBackgroundTasks();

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

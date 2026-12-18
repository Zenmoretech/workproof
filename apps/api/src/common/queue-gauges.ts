import { prisma } from '@workproof/db';
import type { GaugeReader } from './metrics';

/**
 * Queue health for GET /metrics (spec §20 "queue depth and failed jobs").
 * The outbox holds events waiting for the background tasks (automation rules,
 * integrations). A growing backlog or an old waiting event means the background
 * work has stopped or is failing.
 */
export const queueGauges: GaugeReader = async () => {
  const now = Date.now();
  const [pending, oldest, failed] = await Promise.all([
    prisma.outboxEvent.count({ where: { processedAt: null } }),
    prisma.outboxEvent.findFirst({
      where: { processedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.outboxEvent.count({
      where: {
        processedAt: { gte: new Date(now - 86_400_000) },
        lastError: { not: null },
      },
    }),
  ]);
  return [
    {
      name: 'workproof_outbox_pending',
      help: 'Events waiting for background processing.',
      value: pending,
    },
    {
      name: 'workproof_outbox_oldest_pending_seconds',
      help: 'Age of the oldest waiting event (0 when none).',
      value: oldest ? Math.round((now - oldest.createdAt.getTime()) / 1000) : 0,
    },
    {
      name: 'workproof_outbox_failed_24h',
      help: 'Events set aside after repeated failures in the last 24 hours.',
      value: failed,
    },
  ];
};

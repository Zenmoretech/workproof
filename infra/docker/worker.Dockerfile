# syntax=docker/dockerfile:1
# WorkProof background worker: overdue sweeps, delivery retries, thumbnails,
# automation rules and data retention, in its own process. Build from the
# repository root:
#   docker build -f infra/docker/worker.Dockerfile -t workproof-worker .
# Same code and environment variables as the API (it is the API's dist/worker.js).
# Run it with BACKGROUND_TASKS=off on every API server. Optional: the API can do
# this work itself instead (BACKGROUND_TASKS=on, no worker); see docs/deployment.md.

FROM node:22-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workproof/db exec prisma generate \
  && pnpm --filter @workproof/api build

FROM base AS run
ENV NODE_ENV=production
# GET /health on this port for the host's health check (and /metrics with METRICS_TOKEN).
ENV WORKER_PORT=4100
COPY --from=build --chown=node:node /repo /repo
USER node
WORKDIR /repo/apps/api
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WORKER_PORT||4100)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/worker.js"]

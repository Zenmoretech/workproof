# syntax=docker/dockerfile:1
# WorkProof background worker (BullMQ queues on Redis). Build from the repository root:
#   docker build -f infra/docker/worker.Dockerfile -t workproof-worker .
# During the pilot the API runs the timed work itself (BACKGROUND_TASKS=on), so
# this service is optional; see docs/deployment.md.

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
  && pnpm --filter @workproof/worker build

FROM base AS run
ENV NODE_ENV=production
COPY --from=build --chown=node:node /repo /repo
USER node
WORKDIR /repo/apps/worker
CMD ["node", "dist/index.js"]

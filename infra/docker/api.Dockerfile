# syntax=docker/dockerfile:1
# WorkProof API. Build from the repository root:
#   docker build -f infra/docker/api.Dockerfile -t workproof-api .
# Runs as the unprivileged "node" user on port 4000. Settings come from the
# environment at run time (see docs/deployment.md); nothing secret is baked in.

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
COPY --from=build --chown=node:node /repo /repo
USER node
WORKDIR /repo/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]

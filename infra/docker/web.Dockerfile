# syntax=docker/dockerfile:1
# WorkProof web app (Next.js). Build from the repository root:
#   docker build -f infra/docker/web.Dockerfile \
#     --build-arg APP_URL=https://app.example.com \
#     --build-arg API_URL=http://api:4000 \
#     --build-arg STORAGE_PUBLIC_ORIGIN=https://bucket.example.com \
#     -t workproof-web .
# APP_URL, API_URL and STORAGE_PUBLIC_ORIGIN are read when the site is built
# (API forwarding and the security policy), so pass them as build arguments.

FROM node:22-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /repo

FROM base AS build
ARG APP_URL
ARG API_URL
ARG STORAGE_PUBLIC_ORIGIN
# NODE_ENV=production is set only for the build step: set before "pnpm install" it
# would skip the dev packages the build needs (TypeScript, Tailwind).
ENV NEXT_TELEMETRY_DISABLED=1 \
    APP_URL=$APP_URL \
    API_URL=$API_URL \
    STORAGE_PUBLIC_ORIGIN=$STORAGE_PUBLIC_ORIGIN
COPY . .
RUN pnpm install --frozen-lockfile
RUN NODE_ENV=production pnpm --filter @workproof/web build

FROM base AS run
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /repo /repo
USER node
WORKDIR /repo/apps/web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]

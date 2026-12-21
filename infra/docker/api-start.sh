#!/bin/sh
# Applies database migrations, then starts the API. For hosts with no separate
# pre-deploy step (such as Render's free plan). Use it as the start command:
#   sh /repo/infra/docker/api-start.sh
# The command needs no quotes, so it works however the host splits it.
set -e
node /repo/packages/db/node_modules/prisma/build/index.js migrate deploy \
  --schema /repo/packages/db/prisma/schema.prisma
cd /repo/apps/api
exec node dist/server.js

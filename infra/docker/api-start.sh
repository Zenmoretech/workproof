#!/bin/sh
# Gets the database ready (api-prepare.sh), then starts the API. For hosts with
# no separate pre-deploy step (such as Render's free plan). Start command:
#   sh /repo/infra/docker/api-start.sh
# The command needs no quotes, so it works however the host splits it.
set -e
sh /repo/infra/docker/api-prepare.sh
cd /repo/apps/api
exec node dist/server.js

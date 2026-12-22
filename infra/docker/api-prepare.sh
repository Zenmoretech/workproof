#!/bin/sh
# Gets the database ready: applies migrations, then the built-in data every
# installation needs (permissions, system roles, plans). Safe to run on every
# deploy. Never adds demo data when APP_ENV is staging or production.
# Railway runs it as the pre-deploy command; api-start.sh runs it on hosts
# without one (such as Render's free plan).
set -e
cd /repo/packages/db

# A database that is waking up or restarting (Neon scales to zero) can refuse
# the first connections, so try a few times before giving up.
attempt=1
until node node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma; do
  if [ "$attempt" -ge 5 ]; then
    echo "Database still unreachable after $attempt attempts." >&2
    exit 1
  fi
  echo "Database not ready (attempt $attempt of 5). Trying again in 10 seconds..." >&2
  attempt=$((attempt + 1))
  sleep 10
done

node_modules/.bin/tsx prisma/seed.ts

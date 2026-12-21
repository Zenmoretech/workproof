#!/bin/sh
# Gets the database ready: applies migrations, then the built-in data every
# installation needs (permissions, system roles, plans). Safe to run on every
# deploy. Never adds demo data when APP_ENV is staging or production.
# Railway runs it as the pre-deploy command; api-start.sh runs it on hosts
# without one (such as Render's free plan).
set -e
cd /repo/packages/db
node node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma
node_modules/.bin/tsx prisma/seed.ts

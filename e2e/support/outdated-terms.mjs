// Test support only: makes an e2e account's accepted Terms version an old one,
// as if the Terms changed since they signed up, so the "accept the new Terms"
// prompt shows. Uses DATABASE_URL like the API does.
//
//   node e2e/support/outdated-terms.mjs owner@example.com
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../packages/db/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const email = process.argv[2];
if (!email || !email.endsWith('@example.com')) {
  console.error('Refusing: only e2e test addresses (@example.com) can be changed this way.');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`no account ${email}`);
  const { count } = await prisma.legalAcceptance.updateMany({
    where: { userId: user.id, document: 'terms' },
    data: { version: '2000-01-01' },
  });
  console.warn(`made ${count} acceptance(s) outdated`);
} finally {
  await prisma.$disconnect();
}

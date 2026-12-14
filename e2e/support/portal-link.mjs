// Test support only: gives a fresh customer-portal invitation link for a pending
// portal account, standing in for opening the emailed one (browser tests cannot
// read email; the API integration tests cover the real email). Prints the token.
// Uses DATABASE_URL.
//
//   node e2e/support/portal-link.mjs <portalAccountId>
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../packages/db/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const [accountId] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/i.test(accountId ?? '')) {
  console.error('Usage: node e2e/support/portal-link.mjs <portalAccountId>');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const account = await prisma.portalAccount.findUnique({ where: { id: accountId } });
  if (!account || account.status !== 'INVITED') throw new Error('No pending portal invitation.');
  if (!account.email.endsWith('@example.com')) {
    throw new Error('Refusing: only e2e test addresses (@example.com) get links this way.');
  }
  const token = randomBytes(32).toString('base64url');
  await prisma.portalAccount.update({
    where: { id: account.id },
    data: {
      tokenHash: createHash('sha256').update(token).digest('hex'),
      tokenExpiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  process.stdout.write(token);
} finally {
  await prisma.$disconnect();
}

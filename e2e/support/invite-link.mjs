// Test support only: gives a fresh invitation link for an e2e address, standing in
// for opening the emailed one (browser tests cannot read email; the API
// integration tests cover the real email). Prints the token. Uses DATABASE_URL.
//
//   node e2e/support/invite-link.mjs invitee@example.com
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../packages/db/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const email = process.argv[2];
if (!email || !email.endsWith('@example.com')) {
  console.error('Refusing: only e2e test addresses (@example.com) get links this way.');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  // Invitations are found by their link, across companies (no tenant scope needed).
  const invitation = await prisma.invitation.findFirst({
    where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!invitation) throw new Error(`No open invitation for ${email}.`);
  const token = randomBytes(32).toString('base64url');
  await prisma.invitation.update({
    where: { id: invitation.id },
    data: { tokenHash: createHash('sha256').update(token).digest('hex') },
  });
  process.stdout.write(token);
} finally {
  await prisma.$disconnect();
}

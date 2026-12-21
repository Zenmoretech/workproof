import { prisma } from '@workproof/db';
import type { AcceptInvitationInput, RegisterInput } from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { recordActivity } from '../../common/events/activity';
import { AppError } from '../../common/errors/app-error';
import { logger } from '../../common/logger';
import { makeCipher } from '../../common/security/encryption';
import {
  checkPassword,
  hashPassword,
  verifyPassword,
  type PasswordProblem,
} from '../../common/security/password';
import { newToken } from '../../common/security/tokens';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../common/security/totp';
import { env } from '../../config/env';
import * as repo from './auth.repository';
import { LINK_TTL, isLocked, lockUntilAfterFailure } from './auth.policy';

/** Request facts the service records (who, from where). */
export interface Ctx {
  ip: string | undefined;
  requestId: string;
}

const mfaCipher = () => makeCipher(env.SESSION_SECRET, 'mfa-secret');

async function assertPasswordOk(password: string, email: string) {
  const problem = await checkPassword(password, {
    email,
    breachCheck: env.BREACHED_PASSWORD_CHECK,
  });
  if (problem) {
    throw new AppError('VALIDATION_ERROR', passwordMessage(problem), [
      { field: 'password', issue: `password_${problem}` },
    ]);
  }
}

function passwordMessage(p: PasswordProblem) {
  switch (p) {
    case 'too_short':
      return 'Use at least 12 characters.';
    case 'too_long':
      return 'Use at most 128 characters.';
    case 'too_common':
      return 'This password is too common. Choose a less predictable one.';
    case 'contains_email':
      return 'Do not use your email address in your password.';
    case 'breached':
      return 'This password has appeared in a data breach. Choose a different one.';
  }
}

function slugify(name: string) {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : `company-${base}`.replace(/-$/, '');
}

async function uniqueSlug(name: string) {
  const base = slugify(name);
  if (await repo.slugIsFree(base)) return base;
  for (let i = 0; i < 5; i++) {
    const candidate = `${base}-${newToken(3)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')}`;
    if (await repo.slugIsFree(candidate)) return candidate;
  }
  throw new AppError('CONFLICT', 'Could not create a unique company address. Please try again.');
}

async function recordLegalAcceptance(userId: string, ip: string | undefined) {
  await prisma.legalAcceptance.createMany({
    data: [
      { userId, document: 'terms', version: env.TERMS_VERSION, ipAddress: ip ?? null },
      { userId, document: 'privacy', version: env.PRIVACY_VERSION, ipAddress: ip ?? null },
    ],
  });
}

// ---------------------------------------------------------------------------
// Registration (AC-01): a new owner creates an isolated company workspace.
// ---------------------------------------------------------------------------

export async function register(input: RegisterInput, ctx: Ctx) {
  await assertPasswordOk(input.password, input.email);
  if (await repo.findUserByEmail(input.email)) {
    throw new AppError(
      'CONFLICT',
      'An account with this email already exists. Sign in, or reset your password.',
      [{ field: 'email', issue: 'email_taken' }],
    );
  }
  const ownerRole = await repo.findOwnerRole();
  if (!ownerRole)
    throw new Error(
      'System roles are missing. Run the seed (pnpm db:seed, or infra/docker/api-prepare.sh).',
    );

  const passwordHash = await hashPassword(input.password);
  const slug = await uniqueSlug(input.companyName);

  const { user, tenant } = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        name: input.companyName,
        slug,
        countryCode: input.countryCode,
        timezone: input.timezone,
        baseCurrency: input.baseCurrency,
        defaultLanguage: input.language,
        businessCategory: input.businessCategory,
      },
    });
    const user = await tx.user.create({
      data: { email: input.email, name: input.name, passwordHash, language: input.language },
    });
    await tx.membership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: ownerRole.id },
    });
    await tx.legalAcceptance.createMany({
      data: [
        {
          userId: user.id,
          document: 'terms',
          version: env.TERMS_VERSION,
          ipAddress: ctx.ip ?? null,
        },
        {
          userId: user.id,
          document: 'privacy',
          version: env.PRIVACY_VERSION,
          ipAddress: ctx.ip ?? null,
        },
      ],
    });
    // Tenant-owned rows need the tenant context for RLS.
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
    await recordActivity(tx, {
      tenantId: tenant.id,
      actorId: user.id,
      entityType: 'tenant',
      entityId: tenant.id,
      action: 'tenant.created',
      after: { name: tenant.name, slug: tenant.slug },
      requestId: ctx.requestId,
    });
    return { user, tenant };
  });

  await sendVerificationEmail(user.id, user.email, user.name);
  return { userId: user.id, tenantId: tenant.id };
}

// ---------------------------------------------------------------------------
// Sign in / out
// ---------------------------------------------------------------------------

const BAD_LOGIN = () => new AppError('UNAUTHENTICATED', 'Email or password is incorrect.');

export async function login(emailAddress: string, password: string) {
  const user = await repo.findUserByEmail(emailAddress);
  // Verify even when the user does not exist, so timing does not reveal accounts.
  const passwordOk = await verifyPassword(user?.passwordHash ?? null, password);
  if (!user) throw BAD_LOGIN();

  if (isLocked(user.lockedUntil)) {
    throw new AppError(
      'RATE_LIMITED',
      'Too many failed attempts. Try again in 15 minutes, or reset your password.',
    );
  }
  if (!passwordOk) {
    await recordFailure(user);
    throw BAD_LOGIN();
  }
  if (user.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'This account is not active. Contact your administrator.');
  }

  await repo.recordSuccessfulLogin(user.id);
  return {
    userId: user.id,
    activeTenantId: await repo.defaultTenantFor(user.id),
    mfaPending: user.mfaEnabledAt !== null,
  };
}

// ---------------------------------------------------------------------------
// Security alerts (spec §19 account takeover: alerts). The account owner is told
// by email about changes they should recognise, so an attacker cannot act unseen.
// ---------------------------------------------------------------------------

type AlertKind = 'password_changed' | 'mfa_enabled' | 'mfa_disabled' | 'account_locked';

const ALERTS: Record<AlertKind, { subject: string; body: string }> = {
  password_changed: {
    subject: 'Your WorkProof password was changed',
    body: 'The password for your WorkProof account was just changed, and you were signed out on all devices.',
  },
  mfa_enabled: {
    subject: 'Two-step sign-in is now on',
    body: 'Two-step sign-in was turned on for your WorkProof account. You will be asked for a code from your authenticator app when you sign in.',
  },
  mfa_disabled: {
    subject: 'Two-step sign-in was turned off',
    body: 'Two-step sign-in was turned off for your WorkProof account.',
  },
  account_locked: {
    subject: 'Your WorkProof account was locked',
    body: 'Someone entered the wrong password or code for your WorkProof account too many times, so it is locked for 15 minutes.',
  },
};

async function sendSecurityAlert(
  user: { id: string; email: string; name: string },
  kind: AlertKind,
) {
  logger.warn({ event: `auth.${kind}`, actorId: user.id }, `Security alert: ${kind}`);
  const a = ALERTS[kind];
  await safeSend({
    to: user.email,
    subject: a.subject,
    text: `Hello ${user.name},\n\n${a.body}\n\nIf this was you, there is nothing to do. If it was not you, reset your password now at ${env.APP_URL}/forgot-password and tell your company administrator.`,
  });
}

/** Counts a wrong password or code; locks the account and alerts the owner at the limit. */
async function recordFailure(user: {
  id: string;
  email: string;
  name: string;
  failedLoginCount: number;
}) {
  const lockUntil = lockUntilAfterFailure(user.failedLoginCount);
  await repo.recordFailedLogin(user.id, lockUntil);
  if (lockUntil) await sendSecurityAlert(user, 'account_locked');
}

export async function verifyMfaLogin(userId: string, code: string) {
  const user = await repo.findUserById(userId);
  if (!user?.mfaSecretEnc || !user.mfaEnabledAt) throw AppError.unauthenticated();
  if (!verifyTotp(mfaCipher().decrypt(user.mfaSecretEnc), code)) {
    await recordFailure(user);
    throw new AppError('VALIDATION_ERROR', 'That code is not correct. Try the newest code.', [
      { field: 'code', issue: 'code_invalid' },
    ]);
  }
}

/**
 * Which current legal documents the user has not accepted yet. When the Terms or
 * Privacy Policy version changes (TERMS_VERSION / PRIVACY_VERSION), everyone is
 * asked to accept the new version, and the acceptance is recorded.
 */
export async function legalStatus(userId: string) {
  const current = { terms: env.TERMS_VERSION, privacy: env.PRIVACY_VERSION };
  const accepted = await prisma.legalAcceptance.findMany({
    where: {
      userId,
      OR: [
        { document: 'terms', version: current.terms },
        { document: 'privacy', version: current.privacy },
      ],
    },
    select: { document: true },
  });
  const has = new Set(accepted.map((a) => a.document));
  const outdated = (['terms', 'privacy'] as const).filter((d) => !has.has(d));
  return {
    termsVersion: current.terms,
    privacyVersion: current.privacy,
    needsAcceptance: outdated.length > 0,
    outdated,
  };
}

/** POST /auth/accept-terms: records acceptance of the current versions not yet accepted. */
export async function acceptTerms(userId: string, ip: string | undefined) {
  const { outdated, termsVersion, privacyVersion } = await legalStatus(userId);
  if (outdated.length === 0) return;
  await prisma.legalAcceptance.createMany({
    data: outdated.map((document) => ({
      userId,
      document,
      version: document === 'terms' ? termsVersion : privacyVersion,
      ipAddress: ip ?? null,
    })),
  });
}

export async function me(sessionId: string) {
  const row = await repo.loadMe(sessionId);
  // A customer of the open company (no membership there): name the customer too.
  const member = row.user.memberships.some((m) => m.tenantId === row.activeTenantId);
  const account = member
    ? null
    : row.user.portalAccounts.find((p) => p.tenantId === row.activeTenantId);
  const portalCustomer = account
    ? await repo.customerName(account.tenantId, account.customerId)
    : null;
  const legal = await legalStatus(row.userId);
  return { ...row, portalCustomer, legal };
}

export async function switchTenant(sessionId: string, userId: string, tenantId: string) {
  const allowed =
    (await repo.activeMembership(userId, tenantId)) ??
    (await repo.activePortalAccount(userId, tenantId));
  if (!allowed) throw AppError.notFound('Company');
  await prisma.session.update({ where: { id: sessionId }, data: { activeTenantId: tenantId } });
}

// ---------------------------------------------------------------------------
// Email verification and password reset (one-time links)
// ---------------------------------------------------------------------------

async function sendVerificationEmail(userId: string, to: string, name: string) {
  const token = newToken();
  await repo.issueUserToken(userId, 'EMAIL_VERIFICATION', token, LINK_TTL.emailVerification);
  const link = `${env.APP_URL}/verify-email?token=${token}`;
  await safeSend({
    to,
    subject: 'Confirm your email for WorkProof',
    text: `Hello ${name},\n\nPlease confirm your email address by opening this link:\n${link}\n\nThe link works for 48 hours. If you did not create a WorkProof account, you can ignore this email.`,
  });
}

export async function resendVerification(userId: string) {
  const user = await repo.findUserById(userId);
  if (!user || user.emailVerifiedAt) return;
  await sendVerificationEmail(user.id, user.email, user.name);
}

export async function verifyEmail(token: string) {
  const row = await repo.consumeUserToken(token, 'EMAIL_VERIFICATION');
  if (!row) {
    throw new AppError('VALIDATION_ERROR', 'This link is invalid or has expired.', [
      { field: 'token', issue: 'link_invalid' },
    ]);
  }
  await prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
}

/** Always succeeds from the caller's view, so it cannot be used to find accounts. */
export async function forgotPassword(emailAddress: string) {
  const user = await repo.findUserByEmail(emailAddress);
  if (!user || user.status !== 'ACTIVE') return;
  const token = newToken();
  await repo.issueUserToken(user.id, 'PASSWORD_RESET', token, LINK_TTL.passwordReset);
  const link = `${env.APP_URL}/reset-password?token=${token}`;
  await safeSend({
    to: user.email,
    subject: 'Reset your WorkProof password',
    text: `Hello ${user.name},\n\nTo choose a new password, open this link:\n${link}\n\nThe link works for 1 hour and can be used once. If you did not ask for this, you can ignore this email; your password stays the same.`,
  });
}

export async function resetPassword(token: string, password: string, ctx: Ctx) {
  const row = await repo.consumeUserToken(token, 'PASSWORD_RESET');
  if (!row) {
    throw new AppError('VALIDATION_ERROR', 'This link is invalid or has expired.', [
      { field: 'token', issue: 'link_invalid' },
    ]);
  }
  const user = await repo.findUserById(row.userId);
  if (!user) throw AppError.notFound();
  await assertPasswordOk(password, user.email);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(password),
        failedLoginCount: 0,
        lockedUntil: null,
        // Following the emailed link proves the address works.
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      },
    }),
    // spec §14: rotate/revoke sessions on password reset.
    prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  logger.info({ event: 'auth.password_reset', actorId: user.id, requestId: ctx.requestId });
  await sendSecurityAlert(user, 'password_changed');
}

async function safeSend(message: { to: string; subject: string; text: string }) {
  try {
    await mailer.send(message);
  } catch (err) {
    // The action itself succeeded; the user can ask for the email again.
    logger.error({ err, subject: message.subject }, 'Email could not be sent');
  }
}

// ---------------------------------------------------------------------------
// MFA (TOTP authenticator apps)
// ---------------------------------------------------------------------------

export async function mfaSetup(userId: string) {
  const user = await repo.findUserById(userId);
  if (!user) throw AppError.unauthenticated();
  if (user.mfaEnabledAt) {
    throw new AppError('CONFLICT', 'Two-step sign-in is already on.');
  }
  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { mfaSecretEnc: mfaCipher().encrypt(secret) },
  });
  return { secret, otpauthUri: otpauthUri(secret, user.email) };
}

export async function mfaEnable(userId: string, code: string) {
  const user = await repo.findUserById(userId);
  if (!user?.mfaSecretEnc) throw new AppError('CONFLICT', 'Start two-step sign-in setup first.');
  if (user.mfaEnabledAt) return;
  if (!verifyTotp(mfaCipher().decrypt(user.mfaSecretEnc), code)) {
    throw new AppError('VALIDATION_ERROR', 'That code is not correct. Try the newest code.', [
      { field: 'code', issue: 'code_invalid' },
    ]);
  }
  await prisma.user.update({ where: { id: userId }, data: { mfaEnabledAt: new Date() } });
  await sendSecurityAlert(user, 'mfa_enabled');
}

export async function mfaDisable(userId: string, code: string) {
  await verifyMfaLogin(userId, code);
  await prisma.user.update({
    where: { id: userId },
    data: { mfaEnabledAt: null, mfaSecretEnc: null },
  });
  const user = await repo.findUserById(userId);
  if (user) await sendSecurityAlert(user, 'mfa_disabled');
}

// ---------------------------------------------------------------------------
// Invitations (created in F2; accepted here)
// ---------------------------------------------------------------------------

async function usableInvitation(token: string) {
  const inv = await repo.findInvitationByToken(token);
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= new Date()) {
    throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired.');
  }
  return inv;
}

export async function lookupInvitation(token: string) {
  const inv = await usableInvitation(token);
  const existing = await repo.findUserByEmail(inv.email);
  return {
    email: inv.email,
    companyName: inv.tenant.name,
    roleName: inv.role.name,
    existingAccount: existing !== null,
  };
}

export async function acceptInvitation(input: AcceptInvitationInput, ctx: Ctx) {
  const inv = await usableInvitation(input.token);
  let user = await repo.findUserByEmail(inv.email);

  if (user) {
    // Existing account: prove it is theirs with their password.
    if (!(await verifyPassword(user.passwordHash, input.password))) throw BAD_LOGIN();
  } else {
    if (!input.name) {
      throw new AppError('VALIDATION_ERROR', 'Please enter your name.', [
        { field: 'name', issue: 'required' },
      ]);
    }
    await assertPasswordOk(input.password, inv.email);
    user = await prisma.user.create({
      data: {
        email: inv.email,
        name: input.name,
        passwordHash: await hashPassword(input.password),
        // The invitation link reached this inbox, so the address is confirmed.
        emailVerifiedAt: new Date(),
      },
    });
    await recordLegalAcceptance(user.id, ctx.ip);
  }

  const userId = user.id;
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.invitation.updateMany({
      where: { id: inv.id, acceptedAt: null },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count !== 1) throw new AppError('CONFLICT', 'This invitation was already used.');
    await tx.membership.upsert({
      where: { tenantId_userId: { tenantId: inv.tenantId, userId } },
      update: { status: 'ACTIVE', roleId: inv.roleId, branchId: inv.branchId },
      create: {
        tenantId: inv.tenantId,
        userId,
        roleId: inv.roleId,
        branchId: inv.branchId,
        jobTitle: inv.jobTitle,
        employmentType: inv.employmentType,
      },
    });
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${inv.tenantId}, true)`;
    await recordActivity(tx, {
      tenantId: inv.tenantId,
      actorId: userId,
      entityType: 'user',
      entityId: userId,
      action: 'invitation.accepted',
      after: { roleKey: inv.role.key },
      requestId: ctx.requestId,
    });
  });

  return { userId, tenantId: inv.tenantId, mfaPending: user.mfaEnabledAt !== null };
}

// ---------------------------------------------------------------------------
// Customer portal invitations (F11): a customer contact accepts the emailed link,
// creating an account (or proving an existing one) linked to that one customer.
// ---------------------------------------------------------------------------

async function usablePortalInvite(token: string) {
  const acc = await repo.findPortalAccountByToken(token);
  if (
    !acc ||
    acc.status !== 'INVITED' ||
    !acc.tokenExpiresAt ||
    acc.tokenExpiresAt <= new Date() ||
    acc.tenant.status !== 'ACTIVE'
  ) {
    throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired.');
  }
  return acc;
}

export async function lookupPortalInvitation(token: string) {
  const acc = await usablePortalInvite(token);
  const existing = await repo.findUserByEmail(acc.email);
  return {
    email: acc.email,
    companyName: acc.tenant.name,
    customerName: (await repo.customerName(acc.tenantId, acc.customerId))?.name ?? '',
    existingAccount: existing !== null,
  };
}

export async function acceptPortalInvitation(input: AcceptInvitationInput, ctx: Ctx) {
  const acc = await usablePortalInvite(input.token);
  let user = await repo.findUserByEmail(acc.email);

  if (user) {
    if (!(await verifyPassword(user.passwordHash, input.password))) throw BAD_LOGIN();
    if (user.status !== 'ACTIVE') {
      throw new AppError('FORBIDDEN', 'This account is not active. Contact the company.');
    }
  } else {
    await assertPasswordOk(input.password, acc.email);
    user = await prisma.user.create({
      data: {
        email: acc.email,
        name: input.name || acc.name,
        passwordHash: await hashPassword(input.password),
        // The link reached this inbox, so the address is confirmed.
        emailVerifiedAt: new Date(),
      },
    });
    await recordLegalAcceptance(user.id, ctx.ip);
  }

  const userId = user.id;
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.portalAccount.updateMany({
      where: { id: acc.id, status: 'INVITED', tokenHash: acc.tokenHash },
      data: { status: 'ACTIVE', userId, acceptedAt: new Date(), tokenHash: null },
    });
    if (claimed.count !== 1) throw new AppError('CONFLICT', 'This invitation was already used.');
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${acc.tenantId}, true)`;
    await recordActivity(tx, {
      tenantId: acc.tenantId,
      actorId: userId,
      entityType: 'customer',
      entityId: acc.customerId,
      action: 'portal.joined',
      after: { portalAccountId: acc.id },
      requestId: ctx.requestId,
    });
  });

  return { userId, tenantId: acc.tenantId, mfaPending: user.mfaEnabledAt !== null };
}

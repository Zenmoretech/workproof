import type { Request, Response } from 'express';
import type { AcceptInvitationInput, LoginInput, RegisterInput } from '@workproof/shared';
import {
  clearSessionCookie,
  createSession,
  revokeAllSessions,
  revokeSession,
  rotateSession,
  setSessionCookie,
} from '../../common/auth/session';
import { created, ok } from '../../common/http/response';
import { toMeDto } from './auth.mapper';
import * as service from './auth.service';

/** HTTP in, HTTP out. Rules live in auth.service.ts. */

const ctx = (req: Request): service.Ctx => ({ ip: req.ip, requestId: String(req.id) });
const body = <T>(req: Request) => req.valid!.body as T;

async function respondWithMe(req: Request, res: Response, sessionId: string, status = 200) {
  const dto = toMeDto(await service.me(sessionId));
  return status === 201 ? created(req, res, dto) : ok(req, res, dto);
}

export async function register(req: Request, res: Response) {
  const input = body<RegisterInput>(req);
  const { userId, tenantId } = await service.register(input, ctx(req));
  const { token, session } = await createSession(req, userId, {
    activeTenantId: tenantId,
    mfaPending: false,
  });
  setSessionCookie(res, token);
  return respondWithMe(req, res, session.id, 201);
}

export async function login(req: Request, res: Response) {
  const { email, password } = body<LoginInput>(req);
  const result = await service.login(email, password);
  const { token, session } = await createSession(req, result.userId, {
    activeTenantId: result.activeTenantId,
    mfaPending: result.mfaPending,
  });
  setSessionCookie(res, token);
  if (result.mfaPending) return ok(req, res, { mfaRequired: true });
  return respondWithMe(req, res, session.id);
}

export async function verifyMfa(req: Request, res: Response) {
  const s = req.session!;
  await service.verifyMfaLogin(s.userId, body<{ code: string }>(req).code);
  // New token once the second factor is done (session fixation defence).
  setSessionCookie(res, await rotateSession(s.id, { mfaPending: false }));
  return respondWithMe(req, res, s.id);
}

export async function logout(req: Request, res: Response) {
  await revokeSession(req.session!.id);
  clearSessionCookie(res);
  return ok(req, res, { signedOut: true });
}

/** Signs the user out on every device (spec §14: suspected compromise). */
export async function logoutAll(req: Request, res: Response) {
  await revokeAllSessions(req.session!.userId);
  clearSessionCookie(res);
  return ok(req, res, { signedOut: true });
}

/** Rotates the session token (spec §13: refresh tokens rotate and are revocable). */
export async function refresh(req: Request, res: Response) {
  setSessionCookie(res, await rotateSession(req.session!.id));
  return ok(req, res, { refreshed: true });
}

export async function me(req: Request, res: Response) {
  return respondWithMe(req, res, req.session!.id);
}

export async function acceptTerms(req: Request, res: Response) {
  await service.acceptTerms(req.session!.userId, req.ip);
  return respondWithMe(req, res, req.session!.id);
}

export async function switchTenant(req: Request, res: Response) {
  const s = req.session!;
  await service.switchTenant(s.id, s.userId, body<{ tenantId: string }>(req).tenantId);
  return respondWithMe(req, res, s.id);
}

export async function forgotPassword(req: Request, res: Response) {
  await service.forgotPassword(body<{ email: string }>(req).email);
  return ok(req, res, {
    message: 'If an account exists for that email, we have sent a link to reset the password.',
  });
}

export async function resetPassword(req: Request, res: Response) {
  const { token, password } = body<{ token: string; password: string }>(req);
  await service.resetPassword(token, password, ctx(req));
  clearSessionCookie(res);
  return ok(req, res, { passwordReset: true });
}

export async function verifyEmail(req: Request, res: Response) {
  await service.verifyEmail(body<{ token: string }>(req).token);
  return ok(req, res, { emailVerified: true });
}

export async function resendVerification(req: Request, res: Response) {
  await service.resendVerification(req.session!.userId);
  return ok(req, res, { sent: true });
}

export async function mfaSetup(req: Request, res: Response) {
  return ok(req, res, await service.mfaSetup(req.session!.userId));
}

export async function mfaEnable(req: Request, res: Response) {
  await service.mfaEnable(req.session!.userId, body<{ code: string }>(req).code);
  return ok(req, res, { mfaEnabled: true });
}

export async function mfaDisable(req: Request, res: Response) {
  await service.mfaDisable(req.session!.userId, body<{ code: string }>(req).code);
  return ok(req, res, { mfaEnabled: false });
}

export async function lookupInvitation(req: Request, res: Response) {
  return ok(req, res, await service.lookupInvitation(body<{ token: string }>(req).token));
}

export async function acceptInvitation(req: Request, res: Response) {
  const result = await service.acceptInvitation(body<AcceptInvitationInput>(req), ctx(req));
  const { token, session } = await createSession(req, result.userId, {
    activeTenantId: result.tenantId,
    mfaPending: result.mfaPending,
  });
  setSessionCookie(res, token);
  if (result.mfaPending) return ok(req, res, { mfaRequired: true });
  return respondWithMe(req, res, session.id);
}

export async function lookupPortalInvitation(req: Request, res: Response) {
  return ok(req, res, await service.lookupPortalInvitation(body<{ token: string }>(req).token));
}

/** Accept a customer-portal invitation: signs the customer in to that company's portal. */
export async function acceptPortalInvitation(req: Request, res: Response) {
  const result = await service.acceptPortalInvitation(body<AcceptInvitationInput>(req), ctx(req));
  const { token, session } = await createSession(req, result.userId, {
    activeTenantId: result.tenantId,
    mfaPending: result.mfaPending,
  });
  setSessionCookie(res, token);
  if (result.mfaPending) return ok(req, res, { mfaRequired: true });
  return respondWithMe(req, res, session.id);
}

import { Router } from 'express';
import {
  acceptTermsSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaCodeSchema,
  registerSchema,
  resetPasswordSchema,
  switchTenantSchema,
  verifyEmailSchema,
} from '@workproof/shared';
import { authenticate, requireVerifiedEmail } from '../../common/middleware/authenticate';
import { RATE_LIMITS, rateLimit } from '../../common/middleware/rate-limit';
import { limit, rateLimitStore as store } from '../../common/middleware/rate-limit-store';
import { validate } from '../../common/middleware/validate';
import * as c from './auth.controller';

/** /api/v1/auth — spec F1 endpoints. Rate limits per spec §19. */
export const authRouter = Router();

const emailKey = (req: { ip?: string; body?: { email?: unknown } }) =>
  `${req.ip}:${typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : ''}`;

const loginLimit = rateLimit({ name: 'login', ...limit(RATE_LIMITS.login), key: emailKey, store });
const resetLimit = rateLimit({
  name: 'password-reset',
  ...limit(RATE_LIMITS.passwordReset),
  store,
});
const signupLimit = rateLimit({
  name: 'register',
  ...limit({ max: 10, windowMs: 60 * 60_000 }),
  store,
});
const codeLimit = rateLimit({ name: 'mfa', ...limit({ max: 10, windowMs: 15 * 60_000 }), store });

authRouter.post('/register', signupLimit, validate({ body: registerSchema }), c.register);
authRouter.post('/login', loginLimit, validate({ body: loginSchema }), c.login);
authRouter.post(
  '/mfa/verify',
  codeLimit,
  authenticate({ allowMfaPending: true }),
  validate({ body: mfaCodeSchema }),
  c.verifyMfa,
);
authRouter.post('/logout', authenticate({ allowMfaPending: true }), c.logout);
authRouter.post('/logout-all', authenticate({ allowMfaPending: true }), c.logoutAll);
authRouter.post('/refresh', authenticate(), c.refresh);
authRouter.get('/me', authenticate(), c.me);
// New Terms / Privacy Policy versions are accepted again after sign-in.
authRouter.post(
  '/accept-terms',
  authenticate(),
  validate({ body: acceptTermsSchema }),
  c.acceptTerms,
);
authRouter.post(
  '/switch-tenant',
  authenticate(),
  validate({ body: switchTenantSchema }),
  c.switchTenant,
);
authRouter.post(
  '/forgot-password',
  resetLimit,
  validate({ body: forgotPasswordSchema }),
  c.forgotPassword,
);
authRouter.post(
  '/reset-password',
  resetLimit,
  validate({ body: resetPasswordSchema }),
  c.resetPassword,
);
authRouter.post('/verify-email', resetLimit, validate({ body: verifyEmailSchema }), c.verifyEmail);
authRouter.post('/resend-verification', resetLimit, authenticate(), c.resendVerification);
// Sensitive account changes need a confirmed email address (spec §14).
authRouter.post('/mfa/setup', authenticate(), requireVerifiedEmail, c.mfaSetup);
authRouter.post(
  '/mfa/enable',
  codeLimit,
  authenticate(),
  requireVerifiedEmail,
  validate({ body: mfaCodeSchema }),
  c.mfaEnable,
);
authRouter.post(
  '/mfa/disable',
  codeLimit,
  authenticate(),
  requireVerifiedEmail,
  validate({ body: mfaCodeSchema }),
  c.mfaDisable,
);

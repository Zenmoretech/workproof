import { Prisma, prisma, withTenant } from '@workproof/db';
import {
  INTEGRATIONS,
  INTEGRATION_KEYS,
  TESTABLE_INTEGRATIONS,
  paymentWebhookSchema,
  type IntegrationKey,
} from '@workproof/shared';
import { ProviderError, toE164 } from '../../adapters/http';
import { geocode } from '../../adapters/maps/google';
import { sendSms, type SmsSettings } from '../../adapters/messaging/sms';
import { sendWhatsApp, type WhatsAppSettings } from '../../adapters/messaging/whatsapp';
import { PAYHERE_PAID, verifyNotice, type PayHereNotice } from '../../adapters/payments/payhere';
import { checkKey, paidFromEvent, verifyStripeSignature } from '../../adapters/payments/stripe';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { logger } from '../../common/logger';
import { activeMembersWith } from '../../common/members';
import { makeCipher } from '../../common/security/encryption';
import { verifyWebhookSignature } from '../../common/security/webhook-signature';
import { env } from '../../config/env';
import type { AuthContext } from '../../types/express';
import { recordWebhookPayment } from '../invoices/invoices.service';
import { deliverNotifications, queueNotifications } from '../notifications/notifications.service';
import { completeCheckout, type CheckoutPaid } from '../online-payments/complete';

/**
 * F14 integrations (spec §15): per-company connections to outside services.
 * Secrets are sealed with AES-256-GCM and never returned to any browser; the
 * company sees only which fields are set, the status, last sync and last error.
 */

type Ctx = { auth: AuthContext; requestId: string };
const cipher = () => makeCipher(env.SESSION_SECRET, 'integration-credentials');
const MAX_ATTEMPTS = 5;

export function isProvider(p: string): p is IntegrationKey {
  return (INTEGRATION_KEYS as string[]).includes(p);
}

function seal(values: Record<string, string>) {
  return cipher().encrypt(JSON.stringify(values));
}
function unseal(sealed: string | null): Record<string, string> {
  if (!sealed) return {};
  try {
    return JSON.parse(cipher().decrypt(sealed)) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function list(auth: AuthContext) {
  const rows = await withTenant(auth.tenantId, (tx) =>
    tx.integration.findMany({ where: { tenantId: auth.tenantId } }),
  );
  return INTEGRATION_KEYS.map((key) => {
    const def = INTEGRATIONS[key];
    const row = rows.find((r) => r.provider === key);
    const secrets = unseal(row?.credentials ?? null);
    const settings = (row?.settings ?? {}) as Record<string, string>;
    return {
      provider: key,
      category: def.category,
      ready: def.ready,
      status: row?.status ?? 'DISCONNECTED',
      fields: def.fields.map((f) => ({
        key: f.key,
        secret: f.secret,
        ...('choices' in f ? { choices: [...f.choices] } : {}),
        ...('optional' in f ? { optional: true } : {}),
        // Secrets: only whether one is stored. Never the value.
        ...(f.secret ? { isSet: !!secrets[f.key] } : { value: settings[f.key] ?? null }),
      })),
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
      lastError: row?.lastError ?? null,
      lastErrorAt: row?.lastErrorAt?.toISOString() ?? null,
      connectedAt: row?.connectedAt?.toISOString() ?? null,
    };
  });
}

/** Connect or update: secret fields left empty keep their stored value. */
export async function connect(ctx: Ctx, provider: IntegrationKey, values: Record<string, string>) {
  const { auth } = ctx;
  const def = INTEGRATIONS[provider];
  await withTenant(auth.tenantId, async (tx) => {
    const row = await tx.integration.findUnique({
      where: { tenantId_provider: { tenantId: auth.tenantId, provider } },
    });
    const secrets = unseal(row?.credentials ?? null);
    const settings: Record<string, string> = {};
    const fields: readonly {
      key: string;
      secret: boolean;
      choices?: readonly string[];
      optional?: boolean;
    }[] = def.fields;
    for (const f of fields) {
      const v = values[f.key]?.trim();
      if (f.secret) {
        if (v) secrets[f.key] = v;
        if (!secrets[f.key]) {
          throw new AppError('VALIDATION_ERROR', 'Fill in every field.', [
            { field: f.key, issue: 'required' },
          ]);
        }
      } else {
        if (!v && !f.optional) {
          throw new AppError('VALIDATION_ERROR', 'Fill in every field.', [
            { field: f.key, issue: 'required' },
          ]);
        }
        if (v && f.choices && !f.choices.includes(v)) {
          throw new AppError('VALIDATION_ERROR', 'Pick one of the listed options.', [
            { field: f.key, issue: 'not_a_choice' },
          ]);
        }
        settings[f.key] = v ?? '';
      }
    }
    const data = {
      status: 'CONNECTED' as const,
      credentials: seal(secrets),
      settings,
      lastError: null,
      lastErrorAt: null,
      connectedBy: auth.userId,
      connectedAt: new Date(),
      disconnectedAt: null,
    };
    await tx.integration.upsert({
      where: { tenantId_provider: { tenantId: auth.tenantId, provider } },
      update: data,
      create: { tenantId: auth.tenantId, provider, ...data },
    });
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'integration',
      entityId: row?.id ?? auth.tenantId,
      action: 'integration.connected',
      metadata: { provider, fields: def.fields.map((f) => f.key) },
      requestId: ctx.requestId,
    });
  });
  return list(auth);
}

/** Disconnect: the stored secrets are deleted (tokens revoked on our side). */
export async function disconnect(ctx: Ctx, provider: IntegrationKey) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    const row = await tx.integration.findUnique({
      where: { tenantId_provider: { tenantId: auth.tenantId, provider } },
    });
    if (!row || row.status === 'DISCONNECTED') return;
    await tx.integration.update({
      where: { id: row.id },
      data: { status: 'DISCONNECTED', credentials: null, disconnectedAt: new Date() },
    });
    await recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'integration',
      entityId: row.id,
      action: 'integration.disconnected',
      metadata: { provider },
      requestId: ctx.requestId,
    });
  });
  return list(auth);
}

/** A connected integration's secrets, for server-side use only. */
export async function secretsFor(tenantId: string, provider: IntegrationKey) {
  const row = await withTenant(tenantId, (tx) =>
    tx.integration.findUnique({ where: { tenantId_provider: { tenantId, provider } } }),
  );
  if (!row || row.status === 'DISCONNECTED') return null;
  return { secrets: unseal(row.credentials), settings: row.settings as Record<string, string> };
}

/** Notes a successful call: the connection works (clears an earlier problem). */
export async function markWorking(tenantId: string, provider: IntegrationKey) {
  await withTenant(tenantId, (tx) =>
    tx.integration.updateMany({
      where: { tenantId, provider, status: { not: 'DISCONNECTED' } },
      data: { status: 'CONNECTED', lastSyncAt: new Date(), lastError: null, lastErrorAt: null },
    }),
  );
}

/** Marks a connection as failing and tells the company's admins (spec §17 integration failure). */
export async function reportFailure(tenantId: string, provider: string, message: string) {
  const ids = await withTenant(tenantId, async (tx) => {
    await tx.integration.updateMany({
      where: { tenantId, provider },
      data: { status: 'ERROR', lastError: message.slice(0, 500), lastErrorAt: new Date() },
    });
    return queueNotifications(tx, {
      tenantId,
      eventType: 'integration.failed',
      userIds: await activeMembersWith(tenantId, ['company.update'], null, tx),
      payload: { title: provider, reason: message.slice(0, 300) },
      dedupeKey: `integration.failed:${provider}:${new Date().toISOString().slice(0, 13)}`,
    });
  });
  await deliverNotifications(tenantId, ids);
}

// ---------------------------------------------------------------------------
// Incoming events (webhooks): signature, replay window, once-only processing
// ---------------------------------------------------------------------------

/** Runs one event. Each handler opens its own tenant transaction. */
async function handleEvent(tenantId: string, provider: string, payload: unknown) {
  if (provider === 'payments') {
    const e = paymentWebhookSchema.parse(payload);
    return recordWebhookPayment(tenantId, e);
  }
  if (provider === 'stripe' || provider === 'payhere') {
    return completeCheckout(tenantId, provider, payload as CheckoutPaid);
  }
  throw new AppError('VALIDATION_ERROR', `Events from ${provider} are not handled yet.`);
}

/**
 * POST /integrations/webhooks/:provider/:tenantId. The signature (HMAC-SHA256 of
 * timestamp + raw body, with the company's webhook secret) and a 5-minute
 * timestamp window are checked first. Each event id is stored once; a repeated
 * delivery is acknowledged and ignored (AC-13).
 */
export async function receiveWebhook(input: {
  provider: string;
  tenantId: string;
  rawBody: Buffer | undefined;
  body: unknown;
  signature?: string;
  timestamp?: string;
}) {
  if (!isProvider(input.provider)) throw AppError.notFound();
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    select: { id: true },
  });
  if (!tenant) throw AppError.notFound();
  if (input.provider === 'stripe') return receiveStripe(input);
  if (input.provider === 'payhere') return receivePayHere(input);
  const conn = await secretsFor(input.tenantId, input.provider);
  const secret = conn?.secrets.webhookSecret;
  if (!secret || !input.rawBody) throw new AppError('FORBIDDEN', 'Webhook not accepted.');
  const check = verifyWebhookSignature({
    rawBody: input.rawBody,
    signature: input.signature,
    timestamp: input.timestamp,
    secret,
  });
  if (!check.ok) {
    logger.warn(
      { provider: input.provider, tenantId: input.tenantId, reason: check.reason },
      'webhook rejected',
    );
    throw new AppError('FORBIDDEN', 'Webhook not accepted.');
  }
  const body = input.body as { eventId?: unknown; type?: unknown };
  const eventId = typeof body.eventId === 'string' ? body.eventId.slice(0, 200) : null;
  const eventType = typeof body.type === 'string' ? body.type.slice(0, 100) : 'unknown';
  if (!eventId) throw new AppError('VALIDATION_ERROR', 'The event has no id.');
  return storeAndRun(input.tenantId, input.provider, eventId, eventType, input.body);
}

type WebhookInput = Parameters<typeof receiveWebhook>[0];

function refuse(provider: string, tenantId: string, reason: string): never {
  logger.warn({ provider, tenantId, reason }, 'webhook rejected');
  throw new AppError('FORBIDDEN', 'Webhook not accepted.');
}

/** Stripe: Stripe-Signature over the exact bytes; only paid checkouts are acted on. */
async function receiveStripe(input: WebhookInput) {
  const conn = await secretsFor(input.tenantId, 'stripe');
  const secret = conn?.secrets.webhookSecret;
  if (!secret || !input.rawBody) refuse('stripe', input.tenantId, 'not_connected');
  if (!verifyStripeSignature(input.rawBody, input.signature, secret)) {
    refuse('stripe', input.tenantId, 'bad_signature');
  }
  const paid = paidFromEvent(input.body);
  if (!paid) return { received: true, ignored: true };
  if (paid.tenantId !== input.tenantId) refuse('stripe', input.tenantId, 'other_company');
  const payload: CheckoutPaid = {
    checkoutId: paid.checkoutId,
    amount: paid.amount,
    currency: paid.currency,
    reference: paid.sessionId,
    paidAt: paid.paidAt,
  };
  return storeAndRun(input.tenantId, 'stripe', paid.eventId, 'payment.succeeded', payload);
}

/**
 * PayHere: a form post signed with md5sig. The signature covers the order (our
 * checkout id), amount, currency and status, so the event is keyed by the order:
 * a replayed notice records nothing.
 */
async function receivePayHere(input: WebhookInput) {
  const conn = await secretsFor(input.tenantId, 'payhere');
  const n = (input.body ?? {}) as PayHereNotice;
  if (!conn?.secrets.merchantSecret) refuse('payhere', input.tenantId, 'not_connected');
  const cfg = {
    merchantId: conn.settings.merchantId ?? '',
    merchantSecret: conn.secrets.merchantSecret,
    mode: conn.settings.mode === 'live' ? ('live' as const) : ('sandbox' as const),
  };
  if (!verifyNotice(n, cfg)) refuse('payhere', input.tenantId, 'bad_signature');
  if (n.status_code !== PAYHERE_PAID) return { received: true, ignored: true };
  const orderId = String(n.order_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) refuse('payhere', input.tenantId, 'bad_order');
  const payload: CheckoutPaid = {
    checkoutId: orderId,
    amount: String(n.payhere_amount ?? ''),
    currency: String(n.payhere_currency ?? ''),
    reference: n.payment_id ? String(n.payment_id).slice(0, 120) : orderId,
    paidAt: new Date().toISOString(),
  };
  return storeAndRun(input.tenantId, 'payhere', `order:${orderId}`, 'payment.succeeded', payload);
}

/** Each event id is stored once; a repeated delivery is acknowledged and ignored (AC-13). */
async function storeAndRun(
  tenantId: string,
  provider: IntegrationKey,
  eventId: string,
  eventType: string,
  payload: unknown,
) {
  const event = await withTenant(tenantId, async (tx) => {
    try {
      return await tx.integrationEvent.create({
        data: {
          tenantId,
          provider,
          eventId,
          eventType,
          payload: payload as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
      throw err;
    }
  });
  if (!event) return { received: true, duplicate: true };
  await runEvent(event.id, tenantId);
  return { received: true, duplicate: false };
}

// ---------------------------------------------------------------------------
// Trying a connection from the settings page
// ---------------------------------------------------------------------------

export function isTestable(p: IntegrationKey): p is (typeof TESTABLE_INTEGRATIONS)[number] {
  return (TESTABLE_INTEGRATIONS as readonly string[]).includes(p);
}

/**
 * POST /integrations/:provider/test: one harmless call with the saved settings
 * (a test text, a map lookup, a balance check). The result is kept as the
 * connection's status, like any other call.
 */
export async function tryConnection(ctx: Ctx, provider: IntegrationKey, to?: string) {
  const { auth } = ctx;
  if (!isTestable(provider)) {
    throw new AppError('VALIDATION_ERROR', 'This connection cannot be tried from here.');
  }
  const conn = await secretsFor(auth.tenantId, provider);
  if (!conn) throw new AppError('CONFLICT', 'Connect it first.');
  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { name: true, countryCode: true },
  });
  let error: string | null = null;
  try {
    if (provider === 'sms' || provider === 'whatsapp') {
      const number = toE164(to, tenant.countryCode);
      if (!number) {
        throw new AppError('VALIDATION_ERROR', 'Give a phone number to send the test to.', [
          { field: 'to', issue: 'phone_invalid' },
        ]);
      }
      const text = `${tenant.name}: this is a test message from WorkProof. Your connection works.`;
      if (provider === 'sms') await sendSms(smsSettings(conn), number, text);
      else await sendWhatsApp(whatsAppSettings(conn), number, text);
    } else if (provider === 'maps') {
      await geocode(conn.secrets.apiKey ?? '', tenant.countryCode, tenant.countryCode);
    } else {
      await checkKey(conn.secrets.secretKey ?? '');
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    error = err instanceof Error ? err.message : String(err);
  }
  if (error) {
    await withTenant(auth.tenantId, (tx) =>
      tx.integration.updateMany({
        where: { tenantId: auth.tenantId, provider },
        data: { status: 'ERROR', lastError: error.slice(0, 500), lastErrorAt: new Date() },
      }),
    );
  } else {
    await markWorking(auth.tenantId, provider);
  }
  await withTenant(auth.tenantId, (tx) =>
    recordActivity(tx, {
      tenantId: auth.tenantId,
      actorId: auth.userId,
      entityType: 'integration',
      entityId: auth.tenantId,
      action: 'integration.tested',
      metadata: { provider, ok: !error },
      requestId: ctx.requestId,
    }),
  );
  return { ok: !error, error, items: await list(auth) };
}

export function smsSettings(conn: {
  secrets: Record<string, string>;
  settings: Record<string, string>;
}): SmsSettings {
  return {
    service: conn.settings.service === 'twilio' ? 'twilio' : 'notifylk',
    accountId: conn.settings.accountId ?? '',
    senderId: conn.settings.senderId ?? '',
    apiKey: conn.secrets.apiKey ?? '',
  };
}

export function whatsAppSettings(conn: {
  secrets: Record<string, string>;
  settings: Record<string, string>;
}): WhatsAppSettings {
  return {
    phoneNumberId: conn.settings.phoneNumberId ?? '',
    templateName: conn.settings.templateName ?? '',
    templateLanguage: conn.settings.templateLanguage || 'en',
    accessToken: conn.secrets.accessToken ?? '',
  };
}

/** Failures worth telling the admins about: wrong settings, or the provider refusing. */
export function describeFailure(err: unknown) {
  if (err instanceof ProviderError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

/** Processes one stored event; failures are retried with a growing wait, then dead-lettered. */
export async function runEvent(eventId: string, tenantId: string) {
  const event = await withTenant(tenantId, (tx) =>
    tx.integrationEvent.findUnique({ where: { id: eventId } }),
  );
  if (!event || event.status === 'PROCESSED' || event.status === 'DEAD') return;
  try {
    await handleEvent(tenantId, event.provider, event.payload);
    await withTenant(tenantId, (tx) =>
      tx.integrationEvent.update({
        where: { id: event.id },
        data: {
          status: 'PROCESSED',
          processedAt: new Date(),
          attempts: { increment: 1 },
          lastError: null,
        },
      }),
    );
    await withTenant(tenantId, (tx) =>
      tx.integration.updateMany({
        where: { tenantId, provider: event.provider },
        data: { lastSyncAt: new Date() },
      }),
    );
  } catch (err) {
    const attempts = event.attempts + 1;
    const message = err instanceof Error ? err.message : String(err);
    const dead = attempts >= MAX_ATTEMPTS || err instanceof AppError;
    await withTenant(tenantId, (tx) =>
      tx.integrationEvent.update({
        where: { id: event.id },
        data: {
          status: dead ? 'DEAD' : 'FAILED',
          attempts,
          lastError: message.slice(0, 500),
          nextAttempt: dead ? null : new Date(Date.now() + 2 ** attempts * 60_000),
        },
      }),
    );
    if (dead) await reportFailure(tenantId, event.provider, message);
  }
}

/** The sweep's retry pass for failed events whose wait is over. */
export async function retryEvents(tenantId: string) {
  const due = await withTenant(tenantId, (tx) =>
    tx.integrationEvent.findMany({
      where: { status: 'FAILED', nextAttempt: { lte: new Date() } },
      select: { id: true },
      take: 50,
    }),
  );
  for (const e of due) await runEvent(e.id, tenantId);
}

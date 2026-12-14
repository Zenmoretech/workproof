import { createHmac, timingSafeEqual } from 'node:crypto';
import { providerFetch, ProviderError, readJson } from '../http';

/**
 * Card payments through Stripe Checkout (spec F14 "Payments"). WorkProof opens a
 * hosted payment page; Stripe sends a signed event when the customer has paid.
 * Card details never touch WorkProof.
 */

const API = 'https://api.stripe.com/v1';

/** Currencies Stripe counts in whole units (no cents). */
const ZERO_DECIMAL = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);
/** Three-decimal currencies need special rounding at Stripe; not offered. */
const THREE_DECIMAL = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

export function supportsCurrency(currency: string) {
  return !THREE_DECIMAL.has(currency.toUpperCase());
}

/** "1234.50" LKR -> 123450 (cents); JPY stays whole. */
export function toMinor(amount: string, currency: string): number {
  const [whole = '0', frac = ''] = amount.split('.');
  if (ZERO_DECIMAL.has(currency.toUpperCase())) return Number(whole);
  return Number(whole) * 100 + Number(`${frac}00`.slice(0, 2));
}

/** 123450 cents LKR -> "1234.50". */
export function fromMinor(minor: number, currency: string): string {
  if (ZERO_DECIMAL.has(currency.toUpperCase())) return String(minor);
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

const stripeError = (b: unknown) => (b as { error?: { message?: string } } | null)?.error?.message;

export interface StripeCheckoutInput {
  checkoutId: string;
  tenantId: string;
  invoiceId: string;
  description: string;
  amount: string;
  currency: string;
  customerEmail?: string | null;
  successUrl: string;
  cancelUrl: string;
}

/** Opens a hosted payment page. Returns its address and Stripe's session id. */
export async function createCheckoutSession(secretKey: string, input: StripeCheckoutInput) {
  const form = new URLSearchParams({
    mode: 'payment',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.checkoutId,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': input.currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': String(toMinor(input.amount, input.currency)),
    'line_items[0][price_data][product_data][name]': input.description.slice(0, 250),
    'metadata[checkoutId]': input.checkoutId,
    'metadata[tenantId]': input.tenantId,
    'metadata[invoiceId]': input.invoiceId,
  });
  if (input.customerEmail) form.set('customer_email', input.customerEmail);
  const res = await providerFetch(`${API}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      // A retried request opens the same page, not a second one.
      'Idempotency-Key': input.checkoutId,
    },
    body: form.toString(),
  });
  const out = await readJson<{ id: string; url: string }>(res, stripeError);
  if (!out?.url) throw new ProviderError('Stripe did not return a payment page.');
  return { sessionId: out.id, url: out.url };
}

/** Checks a secret key without changing anything (the settings page "Try it"). */
export async function checkKey(secretKey: string) {
  const res = await providerFetch(`${API}/balance`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  await readJson(res, stripeError);
}

/**
 * Stripe-Signature: "t=<unix seconds>,v1=<hex HMAC-SHA256 of 't.body'>". Old
 * events (over 5 minutes) are refused so a captured one cannot be replayed later.
 */
export function verifyStripeSignature(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.trim().split('=') as [string, string]);
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest();
  return sigs.some((s) => {
    const got = Buffer.from(s, 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Signs a body like Stripe does (tests and local trials). */
export function signStripe(body: string, secret: string, t = Math.floor(Date.now() / 1000)) {
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

export interface StripePaid {
  eventId: string;
  checkoutId: string;
  tenantId: string;
  sessionId: string;
  amount: string;
  currency: string;
  paidAt: string;
}

/**
 * The payment in a Stripe event, or null for events WorkProof does not act on
 * (they are acknowledged and ignored).
 */
export function paidFromEvent(event: unknown): StripePaid | null {
  const e = event as {
    id?: string;
    type?: string;
    created?: number;
    data?: {
      object?: {
        id?: string;
        amount_total?: number;
        currency?: string;
        payment_status?: string;
        metadata?: Record<string, string>;
      };
    };
  };
  const ok =
    e.type === 'checkout.session.completed' ||
    e.type === 'checkout.session.async_payment_succeeded';
  const o = e.data?.object;
  if (!ok || !o || o.payment_status !== 'paid') return null;
  if (!e.id || !o.id || typeof o.amount_total !== 'number' || !o.currency) return null;
  const checkoutId = o.metadata?.checkoutId;
  const tenantId = o.metadata?.tenantId;
  if (!checkoutId || !tenantId) return null;
  const currency = o.currency.toUpperCase();
  return {
    eventId: e.id,
    checkoutId,
    tenantId,
    sessionId: o.id,
    amount: fromMinor(o.amount_total, currency),
    currency,
    paidAt: new Date((e.created ?? Date.now() / 1000) * 1000).toISOString(),
  };
}

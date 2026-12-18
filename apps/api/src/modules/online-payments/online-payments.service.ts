import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma, withTenant } from '@workproof/db';
import { CHECKOUT_PROVIDERS, type CheckoutProvider } from '@workproof/shared';
import { checkoutForm } from '../../adapters/payments/payhere';
import { createCheckoutSession, supportsCurrency } from '../../adapters/payments/stripe';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import { env } from '../../config/env';
import { money } from '../invoices/documents';
import {
  displayStatus,
  formatInvoiceNumber,
  pdf as invoicesPdf,
} from '../invoices/invoices.service';
import { describeFailure, reportFailure, secretsFor } from '../integrations/integrations.service';

/**
 * Online invoice payment (spec F14 "Payments", F12). Each issued invoice has a
 * pay address that needs no account: /pay/<token>, where the token names the
 * company and invoice and is signed with the server secret, so it cannot be
 * guessed or changed. It goes in the invoice email, text and customer portal.
 */

const PAYABLE = ['ISSUED', 'PARTIALLY_PAID'];
const hex = (uuid: string) => uuid.replace(/-/g, '');
const uuid = (h: string) =>
  `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

function sign(body: string) {
  return createHmac('sha256', env.SESSION_SECRET)
    .update(`invoice-pay-link:${body}`)
    .digest('base64url')
    .slice(0, 32);
}

/** The pay token for an invoice: 64 hex characters of ids, then a 32-character signature. */
export function payToken(tenantId: string, invoiceId: string) {
  const body = `${hex(tenantId)}${hex(invoiceId)}`;
  return `${body}${sign(body)}`;
}

export function payUrl(tenantId: string, invoiceId: string) {
  return `${env.APP_URL}/pay/${payToken(tenantId, invoiceId)}`;
}

function readToken(token: string) {
  if (!/^[0-9a-f]{64}[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const body = token.slice(0, 64);
  const got = Buffer.from(token.slice(64));
  const want = Buffer.from(sign(body));
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  return { tenantId: uuid(body.slice(0, 32)), invoiceId: uuid(body.slice(32)) };
}

/** The first card provider the company has connected, or null. */
export async function checkoutProvider(tenantId: string): Promise<CheckoutProvider | null> {
  const rows = await withTenant(tenantId, (tx) =>
    tx.integration.findMany({
      where: {
        tenantId,
        provider: { in: [...CHECKOUT_PROVIDERS] },
        status: { not: 'DISCONNECTED' },
      },
      select: { provider: true },
    }),
  );
  return CHECKOUT_PROVIDERS.find((p) => rows.some((r) => r.provider === p)) ?? null;
}

async function loadFor(token: string) {
  const ids = readToken(token);
  if (!ids) throw AppError.notFound('Invoice');
  const tenant = await prisma.tenant.findUnique({
    where: { id: ids.tenantId },
    select: { id: true, name: true, status: true },
  });
  if (!tenant || tenant.status !== 'ACTIVE') throw AppError.notFound('Invoice');
  const invoice = await withTenant(tenant.id, (tx) =>
    tx.invoice.findUnique({
      where: { id: ids.invoiceId },
      include: {
        customer: {
          select: { name: true, email: true, phone: true, billingAddress: true },
        },
        lines: { orderBy: { sortOrder: 'asc' } },
      },
    }),
  );
  if (!invoice || invoice.status === 'DRAFT') throw AppError.notFound('Invoice');
  return { tenant, invoice };
}

/** GET /pay/:token/pdf: the invoice document. The token is the key, as for viewing it. */
export async function pdf(token: string, lang: 'en' | 'ta') {
  const { tenant, invoice } = await loadFor(token);
  return invoicesPdf({ tenantId: tenant.id }, invoice.id, lang);
}

/** GET /pay/:token: what the customer is asked to pay. */
export async function view(token: string) {
  const { tenant, invoice: i } = await loadFor(token);
  const provider = await checkoutProvider(tenant.id);
  const open = PAYABLE.includes(i.status) && Number(i.balanceDue) > 0;
  return {
    company: tenant.name,
    customer: i.customer.name,
    number: formatInvoiceNumber(i.invoiceNumber),
    status: displayStatus(i),
    currency: i.currency,
    total: money(i.total, i.currency),
    amountPaid: money(i.amountPaid, i.currency),
    balanceDue: money(i.balanceDue, i.currency),
    dueAt: i.dueAt?.toISOString().slice(0, 10) ?? null,
    lines: i.lines.map((l) => ({
      description: l.description,
      quantity: String(l.quantity),
      lineTotal: money(l.lineTotal, i.currency),
    })),
    /** Whether the customer can pay here now. */
    canPay: open && !!provider && (provider !== 'stripe' || supportsCurrency(i.currency)),
    provider: open ? provider : null,
  };
}

export type CheckoutStart =
  | { kind: 'redirect'; url: string }
  | { kind: 'form'; action: string; fields: Record<string, string> };

/**
 * POST /pay/:token/checkout: opens a payment for the whole balance with the
 * company's provider. Stripe gives a page address; PayHere a form the browser posts.
 */
export async function start(token: string): Promise<CheckoutStart> {
  const { tenant, invoice: i } = await loadFor(token);
  if (!PAYABLE.includes(i.status) || Number(i.balanceDue) <= 0) {
    throw new AppError('INVALID_TRANSITION', 'This invoice has nothing left to pay.');
  }
  const provider = await checkoutProvider(tenant.id);
  const conn = provider ? await secretsFor(tenant.id, provider) : null;
  if (!provider || !conn) {
    throw new AppError('CONFLICT', 'Online payment is not available for this invoice.');
  }
  if (provider === 'stripe' && !supportsCurrency(i.currency)) {
    throw new AppError('CONFLICT', 'Online payment is not available in this currency.');
  }
  const amount = money(i.balanceDue, i.currency);
  const checkout = await withTenant(tenant.id, async (tx) => {
    const c = await tx.paymentCheckout.create({
      data: { tenantId: tenant.id, invoiceId: i.id, provider, amount, currency: i.currency },
    });
    await recordActivity(tx, {
      tenantId: tenant.id,
      actorId: null,
      source: 'integration',
      entityType: 'invoice',
      entityId: i.id,
      action: 'invoice.checkout_started',
      metadata: { provider, amount, checkoutId: c.id },
    });
    return c;
  });
  const back = `${env.APP_URL}/pay/${token}`;
  const description = `${tenant.name}: invoice ${formatInvoiceNumber(i.invoiceNumber)}`;

  if (provider === 'stripe') {
    try {
      const session = await createCheckoutSession(conn.secrets.secretKey ?? '', {
        checkoutId: checkout.id,
        tenantId: tenant.id,
        invoiceId: i.id,
        description,
        amount,
        currency: i.currency,
        customerEmail: i.customer.email,
        successUrl: `${back}?result=done`,
        cancelUrl: `${back}?result=cancelled`,
      });
      await withTenant(tenant.id, (tx) =>
        tx.paymentCheckout.update({
          where: { id: checkout.id },
          data: { providerRef: session.sessionId },
        }),
      );
      return { kind: 'redirect', url: session.url };
    } catch (err) {
      await withTenant(tenant.id, (tx) =>
        tx.paymentCheckout.update({ where: { id: checkout.id }, data: { status: 'FAILED' } }),
      );
      await reportFailure(tenant.id, 'stripe', describeFailure(err));
      throw new AppError(
        'INTERNAL_ERROR',
        'The payment page could not be opened. Try again later.',
      );
    }
  }

  const form = checkoutForm(
    {
      merchantId: conn.settings.merchantId ?? '',
      merchantSecret: conn.secrets.merchantSecret ?? '',
      mode: conn.settings.mode === 'live' ? 'live' : 'sandbox',
    },
    {
      orderId: checkout.id,
      description,
      amount,
      currency: i.currency,
      customer: {
        name: i.customer.name,
        email: i.customer.email,
        phone: i.customer.phone,
        address: i.customer.billingAddress,
      },
      returnUrl: `${back}?result=done`,
      cancelUrl: `${back}?result=cancelled`,
      notifyUrl: `${env.APP_URL}/api/v1/integrations/webhooks/payhere/${tenant.id}`,
    },
  );
  return { kind: 'form', ...form };
}

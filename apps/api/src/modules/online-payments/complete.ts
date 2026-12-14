import { withTenant } from '@workproof/db';
import { AppError } from '../../common/errors/app-error';
import { recordWebhookPayment } from '../invoices/invoices.service';

/** A confirmed online payment, as the provider's signed message reported it. */
export interface CheckoutPaid {
  checkoutId: string;
  amount: string;
  currency: string;
  /** The provider's own reference (Stripe session id, PayHere payment id). */
  reference: string;
  paidAt: string;
}

/**
 * Records the payment for one online checkout (spec F14 "Payments"). The payment
 * is keyed by the checkout, so a confirmation that arrives twice, or two kinds of
 * confirmation for the same attempt, records it once.
 */
export async function completeCheckout(
  tenantId: string,
  provider: 'stripe' | 'payhere',
  paid: CheckoutPaid,
) {
  const checkout = await withTenant(tenantId, (tx) =>
    tx.paymentCheckout.findFirst({ where: { id: paid.checkoutId, provider } }),
  );
  if (!checkout) {
    throw new AppError('VALIDATION_ERROR', 'The payment names an unknown checkout.');
  }
  if (checkout.status === 'PAID') return { duplicate: true, paymentId: checkout.paymentId };
  if (paid.currency !== checkout.currency) {
    throw new AppError('VALIDATION_ERROR', 'The payment currency does not match the checkout.');
  }
  if (!/^\d{1,12}(\.\d{1,4})?$/.test(paid.amount) || Number(paid.amount) <= 0) {
    throw new AppError('VALIDATION_ERROR', 'The payment amount is not valid.');
  }
  const result = await recordWebhookPayment(tenantId, {
    eventId: `${provider}:${checkout.id}`,
    type: 'payment.succeeded',
    invoiceId: checkout.invoiceId,
    amount: paid.amount,
    currency: paid.currency,
    reference: `${provider === 'stripe' ? 'Stripe' : 'PayHere'} ${paid.reference}`.slice(0, 120),
    paidAt: paid.paidAt,
  });
  await withTenant(tenantId, (tx) =>
    tx.paymentCheckout.updateMany({
      where: { id: checkout.id, status: 'PENDING' },
      data: {
        status: 'PAID',
        paidAt: new Date(paid.paidAt),
        providerRef: paid.reference.slice(0, 200),
        paymentId: result.paymentId,
      },
    }),
  );
  return result;
}

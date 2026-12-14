import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Card and bank payments through PayHere (spec F14 "Payments", Sri Lanka). The
 * customer's browser posts a signed form to PayHere's page; PayHere then calls
 * the notify address with an md5sig made with the merchant secret.
 */

export interface PayHereSettings {
  merchantId: string;
  merchantSecret: string;
  mode: 'sandbox' | 'live';
}

const md5 = (s: string) => createHash('md5').update(s).digest('hex').toUpperCase();

/** PayHere wants amounts with exactly two decimals and no separators. */
export function payhereAmount(amount: string) {
  const [whole = '0', frac = ''] = amount.split('.');
  return `${Number(whole)}.${`${frac}00`.slice(0, 2)}`;
}

export function checkoutAction(mode: PayHereSettings['mode']) {
  return mode === 'live'
    ? 'https://www.payhere.lk/pay/checkout'
    : 'https://sandbox.payhere.lk/pay/checkout';
}

export interface PayHereCheckoutInput {
  orderId: string;
  description: string;
  amount: string;
  currency: string;
  customer: { name: string; email: string | null; phone: string | null; address: string | null };
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
}

/** The form the customer's browser posts to PayHere, with its hash. */
export function checkoutForm(cfg: PayHereSettings, input: PayHereCheckoutInput) {
  const amount = payhereAmount(input.amount);
  const [first, ...rest] = input.customer.name.trim().split(/\s+/);
  const fields: Record<string, string> = {
    merchant_id: cfg.merchantId,
    return_url: input.returnUrl,
    cancel_url: input.cancelUrl,
    notify_url: input.notifyUrl,
    order_id: input.orderId,
    items: input.description.slice(0, 100),
    currency: input.currency,
    amount,
    first_name: first || input.customer.name,
    last_name: rest.join(' ') || '-',
    email: input.customer.email ?? '',
    phone: input.customer.phone ?? '',
    address: input.customer.address ?? '',
    city: '',
    country: 'Sri Lanka',
    hash: md5(
      `${cfg.merchantId}${input.orderId}${amount}${input.currency}${md5(cfg.merchantSecret)}`,
    ),
  };
  return { action: checkoutAction(cfg.mode), fields };
}

export interface PayHereNotice {
  merchant_id?: string;
  order_id?: string;
  payment_id?: string;
  payhere_amount?: string;
  payhere_currency?: string;
  status_code?: string;
  md5sig?: string;
}

/** md5sig = MD5(merchant_id + order_id + amount + currency + status + MD5(secret)), upper case. */
export function signNotice(n: PayHereNotice, merchantSecret: string) {
  return md5(
    `${n.merchant_id ?? ''}${n.order_id ?? ''}${n.payhere_amount ?? ''}${n.payhere_currency ?? ''}${n.status_code ?? ''}${md5(merchantSecret)}`,
  );
}

export function verifyNotice(n: PayHereNotice, cfg: PayHereSettings) {
  if (!n.md5sig || n.merchant_id !== cfg.merchantId) return false;
  const expected = Buffer.from(signNotice(n, cfg.merchantSecret));
  const got = Buffer.from(String(n.md5sig).toUpperCase());
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** status_code 2 = paid; 0 pending; -1 cancelled; -2 failed; -3 charged back. */
export const PAYHERE_PAID = '2';

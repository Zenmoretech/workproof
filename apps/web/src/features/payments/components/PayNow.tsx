'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api-client';

type CheckoutStart =
  | { kind: 'redirect'; url: string }
  | { kind: 'form'; action: string; fields: Record<string, string> };

/** Only the providers' own payment pages are ever opened. */
const ALLOWED_HOSTS = ['checkout.stripe.com', 'www.payhere.lk', 'sandbox.payhere.lk'];
const allowed = (u: string) => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.host);
  } catch {
    return false;
  }
};

/**
 * "Pay now" on the invoice pay page (spec F14 "Payments"): asks the server to
 * open a payment, then sends the browser to the provider's page. Card details
 * are typed there, never on WorkProof.
 */
export function PayNow({ token, label }: { token: string; label: string }) {
  const t = useTranslations('pay');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<CheckoutStart>(`/pay/${token}/checkout`);
      if (r.kind === 'redirect' && allowed(r.url)) {
        window.location.assign(r.url);
        return;
      }
      if (r.kind === 'form' && allowed(r.action)) {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = r.action;
        for (const [name, value] of Object.entries(r.fields)) {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = name;
          input.value = value;
          form.appendChild(input);
        }
        document.body.appendChild(form);
        form.submit();
        return;
      }
      setError(t('failed'));
      setBusy(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('failed'));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {error && <Alert tone="error" title={error} />}
      <Button className="w-full sm:w-auto" disabled={busy} onClick={() => void pay()}>
        {busy ? t('opening') : label}
      </Button>
    </div>
  );
}

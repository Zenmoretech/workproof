import { providerFetch, ProviderError, readJson } from '../http';

/**
 * Text messages (spec F14 "SMS"). Two services: Notify.lk (Sri Lanka) and Twilio
 * (worldwide). The company brings its own account; WorkProof only sends.
 */

export interface SmsSettings {
  service: 'notifylk' | 'twilio';
  /** Notify.lk user id, or Twilio account SID. */
  accountId: string;
  /** Approved sender name (Notify.lk) or the Twilio number / messaging service id. */
  senderId: string;
  /** Notify.lk API key, or Twilio auth token. */
  apiKey: string;
}

/** Sends one text to an international number (+94...). Returns the provider's message id. */
export async function sendSms(cfg: SmsSettings, to: string, text: string): Promise<string> {
  const body = text.slice(0, 640);
  if (cfg.service === 'twilio') {
    const form = new URLSearchParams({ To: to, Body: body });
    if (cfg.senderId.startsWith('MG')) form.set('MessagingServiceSid', cfg.senderId);
    else form.set('From', cfg.senderId);
    const res = await providerFetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountId)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${cfg.accountId}:${cfg.apiKey}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      },
    );
    const out = await readJson<{ sid?: string }>(
      res,
      (b) => (b as { message?: string } | null)?.message,
    );
    return out?.sid ?? 'sent';
  }

  // Notify.lk wants the number without the plus sign.
  const form = new URLSearchParams({
    user_id: cfg.accountId,
    api_key: cfg.apiKey,
    sender_id: cfg.senderId,
    to: to.replace(/^\+/, ''),
    message: body,
  });
  const res = await providerFetch('https://app.notify.lk/api/v1/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const out = await readJson<{ status?: string; data?: unknown; message?: string }>(
    res,
    (b) => (b as { message?: string } | null)?.message,
  );
  // Notify.lk answers 200 with status "error" for a wrong key.
  if (out?.status !== 'success') {
    throw new ProviderError(`Notify.lk: ${out?.message ?? 'not sent'}`, 401);
  }
  return 'sent';
}

import { providerFetch, readJson } from '../http';

/**
 * WhatsApp Business messages through Meta's Cloud API (spec F14 "WhatsApp").
 * Messages a business starts must use a template Meta has approved. The company
 * makes one template whose body is a single variable ({{1}}); WorkProof puts its
 * message there.
 */

export interface WhatsAppSettings {
  phoneNumberId: string;
  templateName: string;
  /** Template language code, e.g. en or en_US. */
  templateLanguage: string;
  accessToken: string;
}

const GRAPH = 'https://graph.facebook.com/v21.0';

/** Template variables may not hold new lines, tabs or more than four spaces in a row. */
export function templateText(text: string) {
  return text
    .replace(/[\r\n\t]+/g, ' · ')
    .replace(/ {4,}/g, '   ')
    .trim()
    .slice(0, 1000);
}

/** Sends one template message to an international number. Returns WhatsApp's message id. */
export async function sendWhatsApp(cfg: WhatsAppSettings, to: string, text: string) {
  const res = await providerFetch(`${GRAPH}/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: cfg.templateName,
        language: { code: cfg.templateLanguage || 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: templateText(text) }] }],
      },
    }),
  });
  const out = await readJson<{ messages?: { id: string }[] }>(
    res,
    (b) => (b as { error?: { message?: string } } | null)?.error?.message,
  );
  return out?.messages?.[0]?.id ?? 'sent';
}

/**
 * Outgoing calls to outside providers (SMS, WhatsApp, card payments, maps).
 * Every adapter goes through providerFetch so tests can put a fake provider in
 * its place; under NODE_ENV=test nothing reaches the network unless a test does.
 */

export type ProviderFetch = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 15_000;

const real: ProviderFetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

const offline: ProviderFetch = async (url) => {
  throw new ProviderError(`Network calls are off in tests (${new URL(url).host}).`);
};

let current: ProviderFetch = process.env.NODE_ENV === 'test' ? offline : real;

export function providerFetch(url: string, init: RequestInit): Promise<Response> {
  return current(url, init);
}

/** Tests only: answer outgoing calls with a fake provider (null puts the default back). */
export function setProviderFetch(fake: ProviderFetch | null) {
  current = fake ?? (process.env.NODE_ENV === 'test' ? offline : real);
}

/** A provider refused or failed a call. `status` is the provider's HTTP status, if any. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
  /** Wrong key, revoked token, unknown account: the company must fix the settings. */
  get isSettingsProblem() {
    return this.status === 401 || this.status === 403;
  }
}

/** Reads a JSON answer; a non-2xx status becomes a ProviderError with the provider's message. */
export async function readJson<T>(res: Response, describe: (body: unknown) => string | undefined) {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const said = describe(body) ?? text.slice(0, 200);
    throw new ProviderError(`${res.status}: ${said || 'no details'}`.slice(0, 300), res.status);
  }
  return body as T;
}

/** E.164 dialling codes for the countries WorkProof is offered in first. */
const DIAL: Record<string, string> = {
  LK: '94',
  IN: '91',
  MV: '960',
  GB: '44',
  US: '1',
  CA: '1',
  AU: '61',
  NZ: '64',
  AE: '971',
  QA: '974',
  SA: '966',
  SG: '65',
  MY: '60',
};

/**
 * A phone number in international form (+94771234567), or null if it cannot be
 * told. Local numbers ("077 123 4567") get the company's country code.
 */
export function toE164(phone: string | null | undefined, countryCode: string): string | null {
  if (!phone) return null;
  let p = phone.replace(/[\s()-]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (!p.startsWith('+')) {
    const dial = DIAL[countryCode.toUpperCase()];
    if (!dial) return null;
    p = `+${dial}${p.replace(/^0+/, '')}`;
  }
  return /^\+[1-9]\d{6,14}$/.test(p) ? p : null;
}

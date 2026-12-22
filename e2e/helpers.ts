import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** Signed-out browser state, for pages that must be seen without a session. */
export const SIGNED_OUT = { cookies: [], origins: [] };

export const PASSWORD = 'tea plantation sunrise';

export function newCompany() {
  const id = randomUUID().slice(0, 8);
  return {
    companyName: `E2E Services ${id}`,
    name: 'E2E Owner',
    email: `e2e-${id}@example.com`,
    password: PASSWORD,
    countryCode: 'LK',
    timezone: 'Asia/Colombo',
    baseCurrency: 'LKR',
    language: 'en',
    businessCategory: 'cleaning',
    acceptTerms: true,
  };
}

/**
 * Calls the API from inside the signed-in page (same origin, same cookies), for
 * setting up data quickly. Returns the response's data, or throws with its error.
 */
export async function apiCall<T = { id: string }>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(`/api/v1${p}`, {
        method: m,
        headers: b === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    [method, path, body] as const,
  );
  if (res.status >= 300)
    throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.json)}`);
  return (res.json as { data: T }).data;
}

/**
 * Next.js fills in the page title a moment after the page appears when moving
 * between pages inside the site. Accessibility checks need the title, so wait
 * for it first (a slow CI machine could otherwise check in that short gap).
 */
export async function waitForTitle(page: Page): Promise<void> {
  await expect(page).not.toHaveTitle(/^\s*$/);
}

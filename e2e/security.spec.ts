import { expect, test } from '@playwright/test';
import { PASSWORD, SIGNED_OUT, newCompany } from './helpers';

/** Findings from the pre-launch security review (docs/security-review.md), checked in a browser. */

test.describe('sign-in redirect', () => {
  test.use({ storageState: SIGNED_OUT });

  test('a "next" address pointing to another site is ignored', async ({ page, request }) => {
    const c = newCompany();
    expect((await request.post('/api/v1/auth/register', { data: c })).status()).toBe(201);
    // Browsers read "/\" as "//", so this would have left the site.
    await page.goto('/login?next=%2F%5Cexample.org%2Fphish');
    await page.getByLabel('Email').fill(c.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app\/overview$/);
  });
});

test('only the pay page may send a form to PayHere', async ({ page }) => {
  const pay = await page.goto(`/pay/${'0'.repeat(64)}${'A'.repeat(32)}`);
  const payPolicy = pay!.headers()['content-security-policy'];
  expect(payPolicy).toContain('form-action');
  expect(payPolicy).toContain('https://www.payhere.lk');

  const other = await page.goto('/login');
  const policy = other!.headers()['content-security-policy'];
  expect(policy).toContain("form-action 'self'");
  expect(policy).not.toContain('payhere');
});

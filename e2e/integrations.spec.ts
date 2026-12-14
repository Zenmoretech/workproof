import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { apiCall } from './helpers';

/**
 * Integrations (spec F14) in the browser: the accounting export, personal
 * calendar links and the invoice pay page. Nothing here calls an outside
 * service, and every connection made is switched off again at the end, because
 * the signed-in company is shared with the other browser tests.
 */

// Company-wide switches: run once, one test at a time.
test.skip(({ isMobile }) => isMobile, 'run once, on desktop');
test.describe.configure({ mode: 'serial' });

const card = (page: Page, name: string) =>
  page.getByTestId('integration').filter({ has: page.getByRole('heading', { name }) });

test('accounting export is switched on in settings and downloads a QuickBooks file', async ({
  page,
}) => {
  await page.goto('/app/settings/integrations');
  const accounting = card(page, 'Accounting');
  await accounting.getByRole('button', { name: 'Connect' }).click();
  await accounting.getByLabel('Accounting software').selectOption('quickbooks');
  await accounting.getByLabel(/Sales account code/).fill('Services');
  await accounting.getByRole('button', { name: 'Save' }).click();
  await expect(accounting.getByText('Connected', { exact: true })).toBeVisible();

  await accounting.getByLabel('Format').selectOption('quickbooks');
  const href = await accounting.getByRole('link', { name: 'Download file' }).getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect((await res.text()).split('\r\n')[0]).toContain('"InvoiceNo"');

  await accounting.getByRole('button', { name: 'Disconnect' }).click();
  await expect(accounting.getByText('Not connected', { exact: true })).toBeVisible();
});

test('a person makes a private calendar link that calendar apps can read', async ({ page }) => {
  await page.goto('/app/settings/notifications');
  await apiCall(page, 'PUT', '/integrations/calendar', { values: {} });
  try {
    await page.reload();
    const feed = page.getByRole('region', { name: 'My jobs in my own calendar' });
    await feed.getByRole('button', { name: 'Make my calendar link' }).click();
    const link = feed.getByLabel('Your private calendar link');
    await expect(link).toHaveValue(/\/api\/v1\/calendar-feeds\/[A-Za-z0-9_-]+\.ics$/);
    const url = new URL(await link.inputValue());
    const ics = await page.request.get(url.pathname);
    expect(ics.status()).toBe(200);
    expect(ics.headers()['content-type']).toContain('text/calendar');
    expect(await ics.text()).toContain('BEGIN:VCALENDAR');

    await feed.getByRole('button', { name: 'Turn off' }).click();
    await expect(feed.getByRole('button', { name: 'Make my calendar link' })).toBeVisible();
    expect((await page.request.get(url.pathname)).status()).toBe(404);
  } finally {
    await apiCall(page, 'POST', '/integrations/calendar/disconnect');
  }
});

test('an open invoice has a pay page the customer can use without an account', async ({
  page,
  browser,
}) => {
  const stamp = randomUUID().slice(0, 8);
  await page.goto('/app/invoices');
  // Stripe keys that are never used: the test does not press "Pay".
  await apiCall(page, 'PUT', '/integrations/stripe', {
    values: { secretKey: 'sk_test_e2e_unused', webhookSecret: 'whsec_e2e_unused' },
  });
  try {
    const customer = await apiCall(page, 'POST', '/customers', {
      customerType: 'BUSINESS',
      name: `Pay page test ${stamp}`,
    });
    const invoice = await apiCall(page, 'POST', '/invoices', {
      customerId: customer.id,
      lines: [{ description: `Filter change ${stamp}`, quantity: '1', unitPrice: '2500' }],
    });
    await apiCall(page, 'POST', `/invoices/${invoice.id}/issue`, {});

    await page.goto(`/app/invoices/${invoice.id}`);
    const section = page.getByRole('region', { name: 'Pay online link' });
    const payUrl = await section.getByRole('link').getAttribute('href');
    expect(payUrl).toMatch(/\/pay\/[0-9a-f]{64}[A-Za-z0-9_-]{32}$/);

    // The customer: a fresh browser with no session.
    const visitor = await browser.newContext();
    const customerPage = await visitor.newPage();
    await customerPage.goto(new URL(payUrl!).pathname);
    await expect(customerPage.getByRole('heading', { level: 1 })).toContainText('INV-');
    await expect(customerPage.getByText(`Filter change ${stamp}`)).toBeVisible();
    await expect(customerPage.getByRole('button', { name: /^Pay .+ now$/ })).toBeVisible();
    await expect(customerPage.getByText(/Stripe's secure page/)).toBeVisible();

    // A changed link is refused.
    const bad = new URL(payUrl!).pathname.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    await customerPage.goto(bad);
    await expect(customerPage.getByText('This payment link does not work')).toBeVisible();
    await visitor.close();
  } finally {
    await apiCall(page, 'POST', '/integrations/stripe/disconnect');
  }
});

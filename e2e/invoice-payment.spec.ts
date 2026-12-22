import { createHmac } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, request, test, type Page } from '@playwright/test';
import { SIGNED_OUT, apiCall, waitForTitle } from './helpers';

/**
 * Quote to cash: quote, invoice, payment, balance (AC-09, AC-10, AC-13, AC-14),
 * as the verified owner from auth.setup.ts.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function aCustomer(page: Page) {
  await page.goto('/app/overview');
  const name = `Coral Bay Hotel ${Date.now()}`;
  const customer = await apiCall(page, 'POST', '/customers', { customerType: 'BUSINESS', name });
  return { id: customer.id, name };
}

/** A draft invoice of 3000.00 (2 × 1500, no tax). */
async function draftInvoice(page: Page) {
  const customer = await aCustomer(page);
  return apiCall<{ id: string }>(page, 'POST', '/invoices', {
    customerId: customer.id,
    lines: [{ description: 'Roof repair', quantity: '2', unitPrice: '1500', taxRate: '0' }],
  });
}

const status = (page: Page) => page.getByTestId('finance-status').first();
/** Each save reloads the whole page; on the local one-connection database that can take a while. */
const RELOAD = { timeout: 15_000 };

test.describe('invoice and payment', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('finance turns an accepted quote into an invoice', async ({ page }) => {
    const customer = await aCustomer(page);
    await page.goto('/app/quotes?new');
    await page.getByRole('combobox', { name: 'Customer' }).selectOption(customer.id);
    await page.getByLabel('Item 1 description').fill('Roof repair');
    await page.getByLabel('Quantity', { exact: true }).fill('2');
    await page.getByLabel('Unit price', { exact: true }).fill('1500');
    await page.getByRole('button', { name: 'Save draft' }).click();

    await expect(page).toHaveURL(/\/app\/quotes\/[0-9a-f-]{36}$/);
    await expect(status(page)).toHaveText('Draft');
    await expect(page.getByText('3000.00').first()).toBeVisible();
    await waitForTitle(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    await page.getByRole('button', { name: 'Send quote' }).click();
    await expect(status(page)).toHaveText('Sent');
    await page.getByLabel('Note about the customer’s decision').fill('Agreed by phone');
    await page.getByRole('button', { name: 'Mark accepted' }).click();
    await expect(status(page)).toHaveText('Accepted');

    await page.getByRole('button', { name: 'Turn into an invoice' }).click();
    await expect(page).toHaveURL(/\/app\/invoices\/[0-9a-f-]{36}$/);
    await expect(status(page)).toHaveText('Draft');
    await expect(page.getByRole('cell', { name: 'Roof repair' })).toBeVisible();
    await expect(page.getByText('3000.00').first()).toBeVisible();
  });

  test('partial and full payments update the balance due', async ({ page }) => {
    const invoice = await draftInvoice(page);
    await page.goto(`/app/invoices/${invoice.id}`);
    await page.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(status(page)).toHaveText('Issued', RELOAD);
    await expect(
      page.getByRole('heading', { level: 1, name: /INV-\d+ · Coral Bay Hotel/ }),
    ).toBeVisible();

    // Part payment.
    await page.getByLabel('Amount', { exact: true }).fill('1000');
    await page.getByLabel('Method').selectOption('BANK_TRANSFER');
    await page.getByLabel('Reference').fill('BT-778');
    await page.getByRole('button', { name: 'Save payment' }).click();
    await expect(status(page)).toHaveText('Partly paid', RELOAD);
    await expect(page.getByTestId('balance-due')).toContainText('2000.00');

    // The rest: the form offers the remaining balance.
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('2000.00');
    await page.getByRole('button', { name: 'Save payment' }).click();
    await expect(status(page)).toHaveText('Paid', RELOAD);
    await expect(page.getByTestId('balance-due')).toHaveText(/^0\.00 LKR$/);
    await expect(page.getByRole('button', { name: 'Save payment' })).toHaveCount(0);
    await waitForTitle(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // The PDF document is a real download from the built API (fonts included).
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download PDF' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^invoice-INV-\d+\.pdf$/);
    const pdf = await page.request.get(
      (await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href'))!,
    );
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

    // The printable copy.
    await page.getByRole('link', { name: 'Printable invoice' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Invoice INV-\d+/ })).toBeVisible(
      RELOAD,
    );
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  });

  test('a repeated payment webhook is applied only once', async ({ page, baseURL }) => {
    const secret = `whsec_${Date.now()}`;
    await page.goto('/app/settings/integrations');
    const me = await apiCall<{ activeTenant: { id: string } }>(page, 'GET', '/auth/me');
    await apiCall(page, 'PUT', '/integrations/payments', {
      values: { providerName: 'TestPay', webhookSecret: secret },
    });
    await page.reload();
    await expect(
      page.getByText(`/webhooks/payments/${me.activeTenant.id}`, { exact: false }),
    ).toBeVisible();
    const invoice = await draftInvoice(page);
    await apiCall(page, 'POST', `/invoices/${invoice.id}/issue`, {});

    // The provider calls from outside: no session, signed with the shared secret.
    const provider = await request.newContext({ baseURL, storageState: SIGNED_OUT });
    const body = JSON.stringify({
      eventId: `evt_${Date.now()}`,
      type: 'payment.succeeded',
      invoiceId: invoice.id,
      amount: '3000',
      currency: 'LKR',
      reference: 'TP-1',
      paidAt: new Date().toISOString(),
    });
    for (let i = 0; i < 2; i++) {
      const ts = String(Math.floor(Date.now() / 1000));
      const res = await provider.post(
        `/api/v1/integrations/webhooks/payments/${me.activeTenant.id}`,
        {
          headers: {
            'Content-Type': 'application/json',
            'x-workproof-timestamp': ts,
            'x-workproof-signature': createHmac('sha256', secret)
              .update(`${ts}.${body}`)
              .digest('hex'),
          },
          data: body,
        },
      );
      expect(res.status()).toBe(200);
    }
    await provider.dispose();

    await expect
      .poll(
        async () =>
          (await apiCall<{ status: string }>(page, 'GET', `/invoices/${invoice.id}`)).status,
        { timeout: 15_000 },
      )
      .toBe('PAID');
    await page.goto(`/app/invoices/${invoice.id}`);
    await expect(page.getByText('from the payment provider')).toHaveCount(1);
    await expect(page.getByTestId('balance-due')).toHaveText(/^0\.00 LKR$/);
  });
});

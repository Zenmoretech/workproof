import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { waitForTitle } from './helpers';

/** F3 customer CRM through the web app, as the verified owner from auth.setup.ts. */
test.describe('customers', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('add a customer with a contact, a site and a note, then find it', async ({ page }) => {
    const name = `Lakeside Hotel ${Date.now()}`;
    await page.goto('/app/customers');
    await page.getByRole('button', { name: 'New customer' }).click();
    await page.getByLabel('Customer type').selectOption('BUSINESS');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Email', { exact: true }).fill('frontdesk@lakeside.example');
    await page.getByLabel('Preferred way to contact').selectOption('WHATSAPP');
    await page.getByRole('button', { name: 'Create customer' }).click();

    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(page.getByText('WhatsApp').first()).toBeVisible();

    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.getByLabel('Name', { exact: true }).last().fill('Anoma Silva');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Anoma Silva').first()).toBeVisible();
    await expect(page.getByText('Primary')).toBeVisible();

    await page.getByRole('button', { name: 'Add site' }).click();
    await page.getByLabel('Site name').fill('Main building');
    await page.getByLabel('Address', { exact: true }).fill('12 Lake Road, Kandy');
    await page.getByLabel('Access instructions (optional)').fill('Report to gate 2');
    await page.getByRole('button', { name: 'Save site' }).click();
    await expect(page.getByText('Access: Report to gate 2')).toBeVisible();

    await page.getByLabel('Add a note').fill('Prefers Saturday morning visits.');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText('Prefers Saturday morning visits.')).toBeVisible();

    await waitForTitle(page);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    await page.goto(`/app/search?q=${encodeURIComponent(name)}`);
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  });

  test('export link downloads a CSV', async ({ page }) => {
    await page.goto('/app/customers');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Export to spreadsheet (CSV)' }).click();
    expect((await download).suggestedFilename()).toMatch(/^customers-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});

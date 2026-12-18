import { expect, test } from '@playwright/test';
import { apiCall } from './helpers';

/**
 * Overview, reports and the integration settings (F13-F15), as the verified owner
 * from auth.setup.ts.
 */
test.describe('reports', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('the overview and reports show figures with their time zone and currency', async ({
    page,
  }) => {
    await page.goto('/app/overview');
    await expect(page.getByRole('list', { name: 'Key figures' })).toBeVisible();
    await expect(page.getByText(/Times in Asia\/Colombo · amounts in LKR/)).toBeVisible();

    await page.goto('/app/reports?from=2031-01-01&to=2031-01-31');
    await expect(page.getByTestId('report-meta')).toContainText('2031-01-01 to 2031-01-31');
    await expect(page.getByRole('table', { name: 'Jobs by stage' })).toBeVisible();

    await page.getByRole('link', { name: 'Money owed' }).click();
    await expect(page.getByRole('columnheader', { name: 'Over 90 days late' })).toBeVisible();

    // The CSV export is a real download with the same figures.
    const csv = page.getByRole('link', { name: 'Download CSV' });
    const res = await page.request.get((await csv.getAttribute('href'))!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');

    // And as a PDF.
    const pdf = await page.request.get(
      (await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href'))!,
    );
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect(pdf.headers()['content-disposition']).toMatch(
      /receivables-2031-01-01-to-2031-01-31\.pdf/,
    );
  });

  test('an integration is connected without showing its secret again', async ({ page }) => {
    await page.goto('/app/settings/integrations');
    const card = (name: string) =>
      page.getByTestId('integration').filter({ has: page.getByRole('heading', { name }) });
    // Email: stored only, never called. (Payments has its own test; Maps would call Google.)
    await apiCall(page, 'PUT', '/integrations/email', {
      values: {
        smtpUrl: 'smtp://user:mail_e2e_secret_value@mail.example.com',
        fromAddress: 'jobs@example.com',
      },
    });
    await page.reload();
    await expect(card('Email').getByText('Connected', { exact: true })).toBeVisible();
    await expect(page.getByText('mail_e2e_secret_value')).toHaveCount(0);
  });
});

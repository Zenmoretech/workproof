import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { apiCall, waitForTitle } from './helpers';

/**
 * First-release gaps through the web app, as the verified owner from auth.setup.ts
 * (owners may do field work too): projects, customer history, the evidence
 * library, staff time and report filters.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** 09:00 on a Monday far ahead, different per test, so parallel tests never clash. */
function mondayMorning() {
  const d = new Date(Date.UTC(2031, 0, 6));
  d.setUTCDate(d.getUTCDate() + 7 * Math.floor(Math.random() * 1500));
  d.setUTCMinutes(9 * 60 - 330); // 09:00 in Asia/Colombo (UTC+5:30)
  return d;
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function setup(page: Page) {
  await page.goto('/app/overview');
  const me = await apiCall<{ user: { id: string } }>(page, 'GET', '/auth/me');
  const name = `Ocean View Apartments ${Date.now()}`;
  const customer = await apiCall(page, 'POST', '/customers', { customerType: 'BUSINESS', name });
  return { userId: me.user.id, customerId: customer.id, customerName: name };
}

/** A job the owner is working on now. */
async function jobInProgress(page: Page, s: Awaited<ReturnType<typeof setup>>, title: string) {
  const start = mondayMorning();
  const job = await apiCall<{ id: string }>(page, 'POST', '/jobs', {
    customerId: s.customerId,
    title,
    scheduledStart: start.toISOString(),
    scheduledEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    assigneeIds: [s.userId],
  });
  await apiCall(page, 'POST', `/jobs/${job.id}/transitions`, { to: 'ACCEPTED' });
  await apiCall(page, 'POST', `/jobs/${job.id}/transitions`, { to: 'IN_PROGRESS' });
  return job;
}

test.describe('first-release gaps', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('a project groups a customer’s jobs, and a stale edit is refused', async ({
    page,
    context,
  }) => {
    const s = await setup(page);
    await page.goto('/app/projects?new');
    await page.getByRole('combobox', { name: 'Customer' }).selectOption(s.customerId);
    await page.getByLabel('Project name').fill('Roof replacement');
    await page.getByLabel(/^Budget/).fill('250000');
    await page.getByLabel('Start date').fill('2031-02-01');
    await page.getByLabel('End date').fill('2031-04-30');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole('heading', { level: 1, name: /P-\d+ · Roof replacement/ }),
    ).toBeVisible();
    const projectId = page.url().split('/').pop()!;

    // A job joins the project from the job form.
    await page.getByRole('link', { name: 'Add a job' }).click();
    await expect(page.getByLabel('Project')).toHaveValue(projectId);
    await page.getByLabel('Job title').fill('Strip old tiles');
    await page.getByRole('button', { name: 'Create job' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Strip old tiles/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /P-\d+ Roof replacement/ })).toBeVisible();

    await page.goto(`/app/projects/${projectId}`);
    await expect(
      page.getByRole('region', { name: 'Jobs' }).getByRole('link', { name: /Strip old tiles/ }),
    ).toBeVisible();
    await expect(page.getByTestId('budget-left')).toHaveText('250000.00 LKR');
    await waitForTitle(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // Two people edit the same project: the second, from an old copy, is refused.
    const other = await context.newPage();
    await other.goto(`/app/projects/${projectId}`);
    await page.getByLabel('Status').selectOption('ACTIVE');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Active', { exact: true }).first()).toBeVisible();
    await other.getByLabel('Project name').fill('Roof replacement (old copy)');
    await other.getByRole('button', { name: 'Save changes' }).click();
    await expect(other.getByText(/Someone else changed this while you were editing/)).toBeVisible();
    await other.close();
  });

  test('the customer page shows jobs, invoices and what is still owed', async ({ page }) => {
    const s = await setup(page);
    const job = await jobInProgress(page, s, 'Lift lobby polish');
    const invoice = await apiCall<{ id: string }>(page, 'POST', '/invoices', {
      customerId: s.customerId,
      lines: [{ description: 'Polish', quantity: '1', unitPrice: '4500', taxRate: '0' }],
    });
    await apiCall(page, 'POST', `/invoices/${invoice.id}/issue`, {});

    await page.goto(`/app/customers/${s.customerId}`);
    const history = page.getByRole('region', { name: 'History' });
    await expect(history.getByRole('link', { name: /Lift lobby polish/ })).toHaveAttribute(
      'href',
      `/app/jobs/${job.id}`,
    );
    await expect(history.getByRole('link', { name: /INV-\d+/ })).toBeVisible();
    await expect(page.getByTestId('customer-outstanding')).toHaveText('Still owes: 4500.00 LKR');
  });

  test('the evidence library and staff time show today’s work', async ({ page }) => {
    const s = await setup(page);
    const job = await jobInProgress(page, s, 'Pool tiling');
    // Upload a photo the way the app does: link, bytes, confirm.
    await page.evaluate(
      async ([jobId, b64]) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const link = await fetch(`/api/v1/jobs/${jobId}/evidence/upload-url`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'pool.png',
            mediaType: 'image/png',
            sizeBytes: bytes.length,
            evidenceType: 'AFTER',
            caption: 'Pool after tiling',
          }),
        }).then((r) => r.json());
        await fetch(link.data.upload.url, {
          method: 'PUT',
          headers: link.data.upload.headers,
          body: bytes,
        });
        await fetch(`/api/v1/jobs/${jobId}/evidence/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ evidenceId: link.data.evidenceId }),
        });
      },
      [job.id, PNG.toString('base64')] as const,
    );

    await page.goto(`/app/evidence?customerId=${s.customerId}`);
    const item = page.getByTestId('library-item').filter({ hasText: 'Pool tiling' });
    await expect(item).toHaveCount(1);
    await expect(item.getByRole('img', { name: 'Pool after tiling' })).toBeVisible();
    await expect(item.getByRole('link', { name: /Pool tiling/ })).toHaveAttribute(
      'href',
      `/app/jobs/${job.id}/evidence`,
    );
    // On the job, the file says whether it was virus-scanned.
    await page.goto(`/app/jobs/${job.id}/evidence`);
    await expect(page.getByTestId('scan-status').first()).toHaveText(/virus-scanned/);

    // The job is running, so it counts on my time sheet up to now.
    await page.goto('/staff/time');
    await expect(page.getByRole('link', { name: /Pool tiling/ })).toBeVisible();
    await expect(page.getByText(/– now/).first()).toBeVisible();
  });

  test('reports filter by customer and can be printed as PDF', async ({ page }) => {
    const s = await setup(page);
    await page.goto('/app/reports?from=2031-01-01&to=2031-01-31');
    // The extra filters open on request, so plain report views stay quick.
    await page.getByRole('link', { name: 'More filters' }).click();
    await page.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(s.customerId);
    await page.getByRole('combobox', { name: 'Job stage', exact: true }).selectOption('COMPLETED');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(new RegExp(`customerId=${s.customerId}`));
    await expect(page).toHaveURL(/status=COMPLETED/);
    await expect(page.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue(
      s.customerId,
    );
    // The CSV carries the same filters.
    await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveAttribute(
      'href',
      new RegExp(`customerId=${s.customerId}.*format=csv`),
    );
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  });
});

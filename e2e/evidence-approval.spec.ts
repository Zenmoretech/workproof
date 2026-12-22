import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SIGNED_OUT, apiCall, waitForTitle } from './helpers';

/**
 * Customer approval through the one-time link (AC-08), as the verified owner from
 * auth.setup.ts plus a signed-out customer. Photo upload (AC-05, AC-06) is
 * covered in jobs.spec.ts.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** 09:00 on a Monday far ahead, different per test, so parallel tests never clash. */
function mondayMorning() {
  const d = new Date(Date.UTC(2031, 0, 6));
  d.setUTCDate(d.getUTCDate() + 7 * Math.floor(Math.random() * 1500));
  d.setUTCMinutes(9 * 60 - 330); // 09:00 in Asia/Colombo (UTC+5:30)
  return d;
}

/** A job with customer approval, worked and submitted: it now waits for the customer. */
async function waitingForCustomer(page: Page) {
  await page.goto('/app/overview');
  const me = await apiCall<{ user: { id: string }; activeTenant: { id: string } }>(
    page,
    'GET',
    '/auth/me',
  );
  const customer = await apiCall(page, 'POST', '/customers', {
    customerType: 'BUSINESS',
    name: `Lagoon Villas ${Date.now()}`,
  });
  await apiCall(page, 'PATCH', `/customers/${customer.id}`, {
    email: `frontdesk-${Date.now()}@example.com`,
  });
  const site = await apiCall(page, 'POST', `/customers/${customer.id}/sites`, {
    label: 'Pool deck',
    address: '4 Lagoon Road, Negombo',
  });
  const start = mondayMorning();
  const job = await apiCall<{ id: string }>(page, 'POST', '/jobs', {
    customerId: customer.id,
    siteId: site.id,
    title: 'Pool deck repair',
    scheduledStart: start.toISOString(),
    scheduledEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    assigneeIds: [me.user.id],
    approvalPolicy: 'CUSTOMER',
  });
  await apiCall(page, 'POST', `/jobs/${job.id}/transitions`, { to: 'ACCEPTED' });
  await apiCall(page, 'POST', `/jobs/${job.id}/transitions`, { to: 'IN_PROGRESS' });
  const sent = await apiCall<{ status: string }>(page, 'POST', `/jobs/${job.id}/submit`, {});
  expect(sent.status).toBe('AWAITING_APPROVAL');
  // Stands in for the emailed link (browser tests cannot read email).
  const token = execFileSync(
    process.execPath,
    ['e2e/support/approval-link.mjs', me.activeTenant.id, job.id],
    { encoding: 'utf8', env: process.env },
  ).trim();
  return { jobId: job.id, token };
}

/** The customer's own browser: no account, no session. */
async function customerPage(browser: Browser, token: string) {
  const context = await browser.newContext({ storageState: SIGNED_OUT });
  const page = await context.newPage();
  await page.goto(`/approve/${token}`);
  await expect(
    page.getByRole('heading', { level: 1, name: /Approve the work: J-\d+ Pool deck repair/ }),
  ).toBeVisible();
  return { context, page };
}

const jobStatus = async (page: Page, jobId: string) =>
  (await apiCall<{ status: string }>(page, 'GET', `/jobs/${jobId}`)).status;

test.describe('evidence and approval', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('customer approves through the one-time link', async ({ page, browser }) => {
    const { jobId, token } = await waitingForCustomer(page);
    const customer = await customerPage(browser, token);

    await waitForTitle(customer.page);

    const results = await new AxeBuilder({ page: customer.page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    await customer.page.getByLabel('Yes, I approve the work').check();
    await customer.page.getByLabel('Comment (optional)').fill('Looks great, thank you');
    await customer.page.getByRole('button', { name: 'Send my answer' }).click();
    await expect(customer.page.getByText('Thank you. You approved the work.')).toBeVisible();
    await expect(customer.page.getByText('Your comment: Looks great, thank you')).toBeVisible();

    // The link works once.
    await customer.page.reload();
    await expect(customer.page.getByText('This link no longer works')).toBeVisible();
    await customer.context.close();

    await expect.poll(() => jobStatus(page, jobId), { timeout: 15_000 }).toBe('COMPLETED');
    await page.goto(`/app/jobs/${jobId}/approval`);
    const requests = page.getByRole('region', { name: 'Approval requests' });
    await expect(requests.getByText('Approved', { exact: true })).toBeVisible();
    await expect(requests.getByText('Submission 1')).toBeVisible();
  });

  test('customer requests rework and the job returns to the staff member', async ({
    page,
    browser,
  }) => {
    const { jobId, token } = await waitingForCustomer(page);
    const customer = await customerPage(browser, token);

    await customer.page.getByLabel('No, something is wrong').check();
    await customer.page
      .getByLabel('Tell us what is wrong or what you want to know')
      .fill('Two tiles are still loose');
    await customer.page.getByRole('button', { name: 'Send my answer' }).click();
    await expect(
      customer.page.getByText('Thank you. We will look at what you told us.'),
    ).toBeVisible();
    await customer.context.close();

    await expect.poll(() => jobStatus(page, jobId), { timeout: 15_000 }).toBe('REWORK_REQUIRED');
    await page.goto(`/staff/jobs/${jobId}`);
    await expect(page.getByTestId('job-status')).toContainText('Rework');
  });
});

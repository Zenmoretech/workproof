import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PASSWORD, SIGNED_OUT, apiCall, waitForTitle } from './helpers';

/**
 * The customer portal (spec §5, F11): the owner invites a customer contact from the
 * customer page; the customer signs up from the link, sees their job and sends a
 * request; the owner sees the request.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('a customer is invited, signs in to the portal, sees their job and sends a request', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.goto('/app/overview');
  const stamp = randomUUID().slice(0, 8);
  const name = `Harbour Offices ${stamp}`;
  const subject = `Extra clean before audit ${stamp}`;
  const customer = await apiCall(page, 'POST', '/customers', { customerType: 'BUSINESS', name });
  const start = new Date(Date.UTC(2031, 2, 3, 3, 30));
  start.setUTCDate(start.getUTCDate() + Math.floor(Math.random() * 3000));
  await apiCall(page, 'POST', '/jobs', {
    customerId: customer.id,
    title: 'Window cleaning, all floors',
    scheduledStart: start.toISOString(),
    scheduledEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
  });

  // The owner invites the contact from the customer page.
  const email = `portal-${stamp}@example.com`;
  await page.goto(`/app/customers/${customer.id}`);
  const panel = page.getByRole('region', { name: 'Customer portal' });
  await panel.getByRole('button', { name: 'Invite to portal' }).click();
  await panel.getByLabel('Name').fill('Ruwan Silva');
  await panel.getByLabel('Email').fill(email);
  await panel.getByRole('button', { name: 'Send invitation' }).click();
  await expect(panel.getByText(`${email} · Invitation sent`)).toBeVisible();

  const accounts = await apiCall<{ id: string; email: string }[]>(
    page,
    'GET',
    `/customers/${customer.id}/portal-accounts`,
  );
  const account = accounts.find((a) => a.email === email)!;
  // Stands in for the emailed link (browser tests cannot read email).
  const token = execFileSync(process.execPath, ['e2e/support/portal-link.mjs', account.id], {
    encoding: 'utf8',
    env: process.env,
  }).trim();

  // The customer's own browser.
  const context = await browser.newContext({ storageState: SIGNED_OUT });
  const cp = await context.newPage();
  await cp.goto(`/portal-invite/${token}`);
  await expect(cp.getByText(`to follow the work for ${name}`)).toBeVisible();
  await cp.getByLabel('Your full name').fill('Ruwan Silva');
  await cp.getByLabel('Choose a password').fill(PASSWORD);
  await cp.getByRole('checkbox').check();
  await cp.getByRole('button', { name: 'Open my portal' }).click();

  await expect(cp).toHaveURL(/\/portal$/);
  await expect(cp.getByRole('heading', { level: 1, name: 'Welcome, Ruwan Silva' })).toBeVisible();
  await waitForTitle(cp);
  const home = await new AxeBuilder({ page: cp }).withTags(WCAG).analyze();
  expect(home.violations).toEqual([]);

  await cp.goto('/portal/jobs');
  await cp.getByRole('link', { name: /J-\d+ Window cleaning, all floors/ }).click();
  await expect(
    cp.getByRole('heading', { level: 1, name: /J-\d+ Window cleaning, all floors/ }),
  ).toBeVisible();

  // Company pages are not for customers: they land back in the portal.
  await cp.goto('/app/overview');
  await expect(cp).toHaveURL(/\/portal$/);

  await cp.goto('/portal/requests');
  await cp.getByLabel('Subject').fill(subject);
  await cp.getByLabel('What do you need?').fill('Please add a deep clean of the lobby next week.');
  await cp.getByRole('button', { name: 'Send' }).click();
  await expect(cp.getByText('Please add a deep clean of the lobby next week.')).toBeVisible();
  await waitForTitle(cp);
  const req = await new AxeBuilder({ page: cp }).withTags(WCAG).analyze();
  expect(req.violations).toEqual([]);
  await context.close();

  // The owner sees it and replies.
  await page.goto('/app/requests');
  const card = page.getByRole('listitem').filter({ hasText: subject });
  await expect(card).toBeVisible();
  await card.getByLabel(/Reply to the customer/).fill('Booked for Tuesday.');
  await card.getByRole('button', { name: 'Save' }).click();
  // Saved: the page reloads and the request leaves the open list.
  await expect(page.getByText(subject)).toHaveCount(0);
  await page.goto('/app/requests?status=CLOSED');
  await expect(page.getByText(subject)).toBeVisible();
});

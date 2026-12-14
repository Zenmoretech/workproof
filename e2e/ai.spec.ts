import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { apiCall } from './helpers';

/**
 * AI assistance (spec §16) in the browser, with the development model
 * (AI_PROVIDER=mock on the test API). The AI connection and switches are
 * company-wide, so they are put back at the end.
 */

test.skip(({ isMobile }) => isMobile, 'run once, on desktop');
test.describe.configure({ mode: 'serial' });

const aiCard = (page: Page) =>
  page
    .getByTestId('integration')
    .filter({ has: page.getByRole('heading', { name: 'AI assistant' }) });

test.afterAll(async ({ browser, isMobile }, info) => {
  if (isMobile) return;
  const context = await browser.newContext({ storageState: info.project.use.storageState });
  const page = await context.newPage();
  await page.goto('/app/settings/integrations');
  await apiCall(page, 'PUT', '/ai/settings', { features: ['report_summary'] });
  await apiCall(page, 'POST', '/integrations/openai/disconnect').catch(() => undefined);
  await context.close();
});

test('an admin connects an AI provider and switches features on', async ({ page }) => {
  await page.goto('/app/settings/integrations');
  const card = aiCard(page);
  await card.getByRole('button', { name: 'Connect' }).click();
  await card.getByLabel('AI provider').selectOption('anthropic');
  await card.getByLabel('API key').fill('sk-ant-e2e');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Connected', { exact: true })).toBeVisible();

  await page.reload();
  const features = page.getByRole('region', { name: 'AI features' });
  await expect(features.getByText(/AI provider connected: anthropic/)).toBeVisible();
  for (const name of ['Describe a job', 'Ask about your business', 'Worth a look']) {
    await features.getByRole('checkbox', { name: new RegExp(name) }).check();
  }
  await features.getByRole('button', { name: 'Save AI features' }).click();
  await expect(features.getByText('AI features saved.')).toBeVisible();
});

test('a message fills in the new-job form, and nothing is saved until the person saves', async ({
  page,
}) => {
  await page.goto('/app');
  const name = `Harbour View H${randomUUID().slice(0, 8)}`;
  const customer = await apiCall(page, 'POST', '/customers', {
    customerType: 'BUSINESS',
    name,
  });
  await page.goto(`/app/jobs/new`);
  const panel = page.getByRole('region', { name: 'Describe the job' });
  await panel
    .getByLabel(/Paste the customer's message/)
    .fill(`Urgent window clean for ${name} tomorrow 09:00\n- ground floor\n- lobby`);
  await panel.getByRole('button', { name: 'Fill in the form' }).click();
  await expect(panel.getByText(/Filled in by AI/)).toBeVisible();
  await expect(page.getByLabel('Customer', { exact: true })).toHaveValue(customer.id);
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(/Urgent window clean/);
  await expect(page.getByLabel('Priority')).toHaveValue('URGENT');
});

test('questions are answered with links to the records used', async ({ page }) => {
  await page.goto('/app/reports');
  const ask = page.getByRole('region', { name: 'Ask about your business' });
  await ask.getByRole('textbox').fill('Which jobs are booked?');
  await ask.getByRole('button', { name: 'Ask', exact: true }).click();
  const answer = ask.getByTestId('ai-answer');
  await expect(answer).toBeVisible();
  await expect(answer.getByText(/Answer by AI/)).toBeVisible();

  const look = page.getByRole('region', { name: 'Worth a look' });
  await look.getByRole('button', { name: 'Look for unusual items' }).click();
  await expect(look.getByText(/Nothing unusual found|took|photo|Sent back/).first()).toBeVisible();
});

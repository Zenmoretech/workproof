import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { newCompany, SIGNED_OUT } from './helpers';

/**
 * Data retention in the browser (docs/legal/retention-schedule.md): the owner
 * downloads everything, asks to close the account and changes their mind; new
 * Terms are accepted again. Each test uses its own new company.
 */

test.use({ storageState: SIGNED_OUT });

async function signedUpOwner(page: Page) {
  const company = newCompany();
  const res = await page.request.post('/api/v1/auth/register', { data: company });
  expect(res.status(), await res.text()).toBe(201);
  return company;
}

test('an owner downloads all company data, asks to close the account, then keeps it open', async ({
  page,
}) => {
  const company = await signedUpOwner(page);
  await page.goto('/app/settings/company');

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download all data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^workproof-export-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(data.company.name).toBe(company.companyName);

  const confirmName = page.getByLabel(/Type the company name to confirm/);
  const dialog = page.getByRole('dialog', { name: 'Close this company account?' });

  // The name has to match.
  await confirmName.fill('Some other company');
  await page.getByRole('button', { name: 'Close the account' }).click();
  await dialog.getByRole('button', { name: 'Close the account' }).click();
  await expect(page.getByText('This does not match the company name.')).toBeVisible();

  await confirmName.fill(company.companyName);
  await page.getByRole('button', { name: 'Close the account' }).click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Close the account' }).click();
  await expect(page.getByText(/This account closes on/)).toBeVisible();
  await expect(page.getByTestId('closure-banner')).toBeVisible();

  await page.getByRole('button', { name: 'Keep the account open' }).click();
  await expect(page.getByLabel(/Type the company name to confirm/)).toBeVisible();
  await expect(page.getByTestId('closure-banner')).toHaveCount(0);
});

test('after the Terms change, people are asked to accept them again', async ({ page }) => {
  const company = await signedUpOwner(page);
  await page.goto('/app/overview');
  await expect(page.getByTestId('terms-update')).toHaveCount(0);

  execFileSync(process.execPath, ['e2e/support/outdated-terms.mjs', company.email], {
    stdio: 'inherit',
  });
  await page.reload();
  const prompt = page.getByTestId('terms-update');
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
    'href',
    '/legal/terms',
  );
  await prompt.getByRole('button', { name: 'I accept' }).click();
  await expect(page.getByTestId('terms-update')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('terms-update')).toHaveCount(0);
});

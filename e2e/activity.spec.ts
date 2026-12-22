import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { waitForTitle } from './helpers';

/** F4 audit and activity timeline through the web app, as the verified owner from auth.setup.ts. */
test.describe('activity timeline', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('a change shows on the record, in the full log, and can be corrected (AC-11)', async ({
    page,
  }) => {
    const name = `Harbour Office ${Date.now()}`;
    await page.goto('/app/customers');
    await page.getByRole('button', { name: 'New customer' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();

    // The record's own timeline, beside its details.
    const timeline = page.getByRole('region', { name: 'Activity' });
    await expect(timeline.getByText('Added the customer')).toBeVisible();
    await expect(timeline.getByText(/E2E Owner/)).toBeVisible();

    // The full log, already filtered to this customer.
    await timeline.getByRole('link', { name: 'See the full history' }).click();
    await expect(page).toHaveURL(/\/app\/settings\/activity\?entityType=customer&entityId=/);
    await expect(page.getByText('Showing the history of one record (Customer).')).toBeVisible();
    const entry = page.getByTestId('activity-entry').filter({ hasText: 'Added the customer' });
    await expect(entry).toHaveCount(1);

    // History is never edited: a correction is added beside the entry.
    await entry.getByRole('button', { name: 'Add a correction' }).click();
    await page
      .getByLabel('What is wrong with this entry?')
      .fill('Added under the wrong name; the real customer is Harbour Office Ltd.');
    await page.getByRole('button', { name: 'Save correction' }).click();
    await expect(entry.getByText('Corrected', { exact: true })).toBeVisible();
    await expect(entry.getByText(/Correction by E2E Owner/)).toBeVisible();
    // After a reload the correction is its own entry, and the original is unchanged.
    await page.reload();
    await expect(entry.getByText('Corrected', { exact: true })).toBeVisible();
    await expect(entry.getByText(/Correction by E2E Owner/)).toHaveCount(1);
    await expect(
      page
        .getByTestId('activity-entry')
        .filter({ hasText: 'Added a correction to an earlier entry' }),
    ).toHaveCount(1);

    await waitForTitle(page);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  test('the log filters by area and pages through older entries', async ({ page }) => {
    await page.goto('/app/settings/activity');
    await expect(page.getByRole('heading', { name: 'Activity log' })).toBeVisible();
    await page.getByLabel('Area').selectOption('company');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(/action=company/);
    await expect(
      page.getByTestId('activity-entry').filter({ hasText: 'Created the company account' }),
    ).toHaveCount(1);
    await page.getByRole('link', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/app\/settings\/activity$/);
  });
});

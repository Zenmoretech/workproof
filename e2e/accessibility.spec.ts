import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { SIGNED_OUT, waitForTitle } from './helpers';

/**
 * Spec §10 accessibility baseline: automated WCAG 2.2 A/AA checks (axe-core) on
 * every surface, in English and Tamil, on desktop and phone sizes. Automated
 * checks catch roughly a third of issues; keyboard and screen-reader passes are
 * still done by hand before release (Appendix E).
 */
const PAGES = [
  '/app/overview',
  '/app/jobs',
  '/app/jobs/new',
  '/app/calendar',
  '/app/dispatch',
  '/app/approvals',
  '/app/notifications',
  '/app/settings/job-types',
  '/app/settings/checklists',
  '/app/settings/notifications',
  '/app/search?q=boiler',
  '/app/onboarding',
  '/app/settings/company',
  '/app/settings/branches',
  '/app/account',
  '/app/team',
  '/app/settings/roles',
  '/app/settings/activity',
  '/app/customers',
  '/app/settings/users',
  '/app/quotes',
  '/app/quotes?new',
  '/app/invoices',
  '/app/invoices?new',
  '/app/payments',
  '/app/expenses',
  '/app/reports',
  '/app/reports?report=financial',
  '/app/reports?report=receivables',
  '/app/settings/integrations',
  '/app/settings/subscription',
  '/app/settings/fields',
  '/app/settings/automations',
  '/app/projects',
  '/app/service-plans',
  '/app/service-plans?new',
  '/app/requests',
  '/app/projects?new',
  '/app/evidence',
  '/staff',
  '/staff/capture',
  '/staff/calendar',
  '/staff/profile',
  '/staff/notifications',
  '/staff/time',
  '/portal/jobs',
  '/admin',
  '/offline',
];

/** Pages only seen signed out. */
const PUBLIC_PAGES = [
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password?token=x',
  '/legal/terms',
  '/help',
  '/status',
  '/approve/not-a-real-link-0000000000000',
];

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const locale of ['en', 'ta']) {
  test.describe(`accessibility (${locale})`, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await context.addCookies([{ name: 'NEXT_LOCALE', value: locale, url: baseURL! }]);
    });

    test.describe('signed out', () => {
      test.use({ storageState: SIGNED_OUT });
      for (const path of PUBLIC_PAGES) {
        test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
          // Check the settled page, not a frame halfway through an entrance animation.
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.goto(path);
          await waitForTitle(page);
          const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
          expect(
            results.violations.map(
              (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
            ),
          ).toEqual([]);
        });
      }
    });

    for (const path of PAGES) {
      test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
        await page.goto(path);
        await waitForTitle(page);
        const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
        const summary = results.violations.map(
          (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
        expect(summary).toEqual([]);
      });
    }
  });
}

test('every page has a skip link to the main content', async ({ page }) => {
  await page.goto('/app/overview');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

test('staff app shows an offline banner when the connection drops', async ({ page, context }) => {
  await page.goto('/staff');
  await expect(
    page.getByText('You are offline. Your changes are kept on this phone.'),
  ).toBeHidden();
  await context.setOffline(true);
  await expect(
    page.getByText('You are offline. Your changes are kept on this phone.'),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByText('You are offline. Your changes are kept on this phone.'),
  ).toBeHidden();
});

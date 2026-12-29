import { expect, test } from '@playwright/test';
import { SIGNED_OUT, apiCall } from './helpers';

/**
 * Smoke tests: the shell, navigation rules (spec §5) and PWA basics. Signed-in
 * tests run as the company owner registered in auth.setup.ts.
 */

test.describe('signed out', () => {
  test.use({ storageState: SIGNED_OUT });

  test('login page shows the sign-in form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    // Never a GET form: a password must not end up in the URL, even without JavaScript.
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
  });

  test('home page explains WorkProof and leads to sign-up and sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Every Job. Every Action. Every Proof.' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'How it works' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Everything a job needs' })).toBeVisible();
    await page.getByRole('link', { name: 'Create a company account' }).first().click();
    await expect(page).toHaveURL(/\/register$/);
    await page.goto('/');
    await page.getByRole('main').getByRole('link', { name: 'Sign in' }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    // The logo on the sign-in page leads back to the home page.
    await page.getByRole('link', { name: 'WorkProof' }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('home page in Tamil', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'ta', url: baseURL! }]);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'ஒவ்வொரு வேலை. ஒவ்வொரு செயல். ஒவ்வொரு சான்று.' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'இது எப்படி இயங்குகிறது' })).toBeVisible();
  });

  test('home page answers common questions', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Questions people ask' })).toBeVisible();
    const question = page.getByText('What happens when there is no signal on site?');
    const answer = page.getByText('Staff keep working.', { exact: false });
    await expect(answer).toBeHidden();
    await question.click();
    await expect(answer).toBeVisible();
  });

  test('home page animations end with every section visible', async ({ page }) => {
    await page.goto('/');
    // Scroll down the page like a visitor, so each section animates in.
    const height = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y <= height; y += 500) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(120);
    }
    await expect(page.locator('.reveal-pending')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'See every job clearly' })).toBeVisible();
  });

  test('home page with reduced motion shows everything at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('.reveal-pending')).toHaveCount(0);
    // The moving strip of industries is replaced by one still list.
    await expect(page.getByRole('list').filter({ hasText: 'Pest control' })).toHaveCount(1);
  });

  test('sign-in page links to the home page', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'What is WorkProof?' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("help page has a guide for each kind of user, using the app's own button names", async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Help' }).click();
    await expect(page).toHaveURL(/\/help$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
    for (const name of [
      'Getting started (company owners)',
      'Running jobs (office staff)',
      'Doing the work (field staff)',
      'For customers',
      'Your account',
      'If something goes wrong',
    ]) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    await expect(page.getByText('Invite your team from Team → “Invite people”.')).toBeVisible();
    await page.getByRole('link', { name: 'Doing the work (field staff)' }).click();
    await expect(page).toHaveURL(/#staff$/);
  });

  test('help page in Tamil', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'ta', url: baseURL! }]);
    await page.goto('/help');
    await expect(page.getByRole('heading', { level: 1, name: 'உதவி' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'வேலையைச் செய்தல் (களப் பணியாளர்கள்)' }),
    ).toBeVisible();
  });

  test('status page shows that the website and the service are working', async ({ page }) => {
    await page.goto('/status');
    await expect(page.getByRole('heading', { level: 1, name: 'WorkProof status' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Everything is working');
    await expect(
      page.getByText('Service (sign-in, jobs, photos, invoices): Working'),
    ).toBeVisible();
  });

  test('search engines get a sitemap and robots file', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    const robotsText = await robots.text();
    expect(robotsText).toContain('Disallow: /app');
    expect(robotsText).toContain('Sitemap:');
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain('/register</loc>');
    expect(await sitemap.text()).toContain('/help</loc>');
  });

  test('shared links get a preview image', async ({ page, request }) => {
    await page.goto('/');
    const image = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(image).toBeTruthy();
    const response = await request.get(new URL(image!).pathname);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/png');
  });

  test('unknown pages return 404', async ({ page }) => {
    const response = await page.goto('/does-not-exist');
    expect(response?.status()).toBe(404);
  });

  test('Tamil is used when chosen', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'ta', url: baseURL! }]);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'உள்நுழைக' })).toBeVisible();
  });
});

test('signed-in users skip the home page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/app\/overview$/);
});

test.describe('desktop company console', () => {
  test.skip(({ isMobile }) => isMobile, 'sidebar is desktop only');

  test('sidebar follows the spec order with a Finance group', async ({ page }) => {
    await page.goto('/app/overview');
    const nav = page.getByRole('navigation', { name: 'Main navigation' }).first();
    for (const name of ['Overview', 'Jobs', 'Evidence', 'Approvals', 'Reports', 'Settings']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
    const finance = nav.getByRole('group', { name: 'Finance' });
    for (const name of ['Quotes', 'Invoices', 'Payments', 'Expenses']) {
      await expect(finance.getByRole('link', { name })).toBeVisible();
    }
  });

  test('current page is marked in the sidebar', async ({ page }) => {
    await page.goto('/app/jobs');
    const nav = page.getByRole('navigation', { name: 'Main navigation' }).first();
    await expect(nav.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('global search opens the search page with the query', async ({ page }) => {
    await page.goto('/app/overview');
    const box = page.getByRole('searchbox', { name: 'Search jobs, customers and invoices' });
    await box.fill('boiler');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/app\/search\?q=boiler/);
    await expect(page.getByRole('heading', { name: 'Search', level: 1 })).toBeVisible();
  });

  test('create job is one tap from any company page', async ({ page }) => {
    await page.goto('/app/customers');
    await page.getByRole('link', { name: 'New job' }).click();
    await expect(page).toHaveURL(/\/app\/jobs\/new$/);
  });

  test('detail pages show status, owner, next action and activity', async ({ page }) => {
    await page.goto('/app/overview');
    const customer = await apiCall(page, 'POST', '/customers', {
      customerType: 'BUSINESS',
      name: 'Smoke Ltd',
    });
    const job = await apiCall<{ id: string; number: string }>(page, 'POST', '/jobs', {
      customerId: customer.id,
      title: 'Smoke test job',
    });
    // Job numbers work in the address too.
    await page.goto(`/app/jobs/${job.number}`);
    await expect(page).toHaveURL(new RegExp(`/app/jobs/${job.id}`));
    // On a job, the "owner" fact is the people doing it.
    for (const label of ['Status', 'People', 'Next action']) {
      await expect(page.getByRole('term').filter({ hasText: label }).first()).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
  });
});

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'bottom tabs are mobile only');

  test('company console uses bottom tabs', async ({ page }) => {
    await page.goto('/app/overview');
    const tabs = page.getByRole('navigation', { name: 'Main navigation' }).last();
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Jobs' })).toBeVisible();
  });

  test('evidence capture is within two taps of staff home', async ({ page }) => {
    await page.goto('/staff');
    await page.getByRole('link', { name: 'Capture evidence' }).click(); // tap 1
    await expect(page).toHaveURL(/\/staff\/capture$/);
    // Tap 2 picks the job; the job list arrives with F8.
    await expect(page.getByRole('heading', { name: 'Capture evidence' })).toBeVisible();
  });
});

test('pages send the security headers (spec §19)', async ({ request }) => {
  const headers = (await request.get('/login')).headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['permissions-policy']).toContain('camera=(self)');
  expect(headers['x-powered-by']).toBeUndefined();
});

test('pages work under the Content Security Policy', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) {
      violations.push(msg.text());
    }
  });
  await page.goto('/app/overview');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The language switcher is client-side React: it only works if scripts ran.
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ta');
  // Switching language redraws the page on the server; allow for a busy test machine.
  await expect(page.locator('html')).toHaveAttribute('lang', 'ta', { timeout: 15_000 });
  expect(violations).toEqual([]);
});

test.describe('PWA', () => {
  test('manifest lists PNG and maskable icons that load', async ({ request }) => {
    const manifest = await (await request.get('/manifest.webmanifest')).json();
    const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons;
    expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const icon of icons) {
      expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
    }
  });

  test('service worker is served uncached', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.ok()).toBe(true);
    expect(res.headers()['content-type']).toContain('javascript');
    expect(res.headers()['cache-control']).toContain('no-cache');
  });

  test('offline page renders', async ({ page }) => {
    await page.goto('/offline');
    await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  });

  test('without a connection, pages fall back to the offline page', async ({ page, context }) => {
    await page.goto('/login');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    // On a busy CI machine the browser's offline switch can take a moment to reach
    // the service worker, so the first page load may fail outright. Try again.
    await expect(async () => {
      await page.goto('/app/overview').catch(() => undefined);
      await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 20_000 });
    await context.setOffline(false);
  });
});

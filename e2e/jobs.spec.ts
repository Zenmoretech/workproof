import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { apiCall, waitForTitle } from './helpers';

/**
 * F5-F10 through the web app, as the verified owner from auth.setup.ts (owners
 * may do field work too, so the same person plays manager and staff).
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** A Monday far ahead, different per test, so parallel tests never clash on schedules. */
function aMonday() {
  const d = new Date(Date.UTC(2031, 0, 6));
  d.setUTCDate(d.getUTCDate() + 7 * Math.floor(Math.random() * 1500));
  return d.toISOString().slice(0, 10);
}

/** 09:00 and 11:00 on that day in Asia/Colombo (UTC+5:30). */
const at = (day: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const utc = new Date(`${day}T00:00:00Z`);
  utc.setUTCMinutes(h! * 60 + m! - 330);
  return utc.toISOString();
};

async function setup(page: Page) {
  await page.goto('/app/overview');
  const me = await apiCall<{ user: { id: string } }>(page, 'GET', '/auth/me');
  const name = `Harbour Hotel ${Date.now()}`;
  const customer = await apiCall(page, 'POST', '/customers', { customerType: 'BUSINESS', name });
  const site = await apiCall(page, 'POST', `/customers/${customer.id}/sites`, {
    label: 'Lobby',
    address: '1 Harbour Road, Galle',
    accessNotes: 'Ask for the night manager',
  });
  return { userId: me.user.id, customerId: customer.id, siteId: site.id, customerName: name };
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('jobs', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('a manager creates, schedules and assigns a job (AC-03)', async ({ page }) => {
    const s = await setup(page);
    const day = aMonday();
    await page.goto('/app/jobs/new');
    await page.getByLabel('Customer', { exact: true }).selectOption(s.customerId);
    await expect(page.getByLabel('Site', { exact: true }).locator('option')).toHaveCount(2);
    await page.getByLabel('Site', { exact: true }).selectOption(s.siteId);
    await page.getByLabel('Job title').fill('Lobby deep clean');
    await page.getByLabel('Date', { exact: true }).fill(day);
    await page.getByLabel('Start', { exact: true }).fill('09:00');
    await page.getByLabel('End', { exact: true }).fill('11:00');
    await page.getByRole('checkbox', { name: /E2E Owner/ }).check();
    await page.getByLabel('Photos required').fill('1');
    await page.getByLabel('Tasks', { exact: true }).fill('Mop floors\nPolish glass');
    await page.getByRole('button', { name: 'Create job' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: /J-\d+ · Lobby deep clean/ }),
    ).toBeVisible();
    await expect(page.getByTestId('job-status')).toContainText('Assigned');
    await expect(page.getByText('Ask for the night manager', { exact: false })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Mop floors' })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Activity' }).getByText('Created the job'),
    ).toBeVisible();

    await waitForTitle(page);

    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // It shows on the calendar and the dispatch board that day.
    await page.goto(`/app/calendar?view=week&date=${day}`);
    await expect(page.getByRole('link', { name: /Lobby deep clean/ })).toBeVisible();
    await page.goto(`/app/dispatch?date=${day}`);
    await expect(page.getByTestId('dispatch-lane').filter({ hasText: 'E2E Owner' })).toContainText(
      'Lobby deep clean',
    );
  });

  test('the assignee works the job in the staff app, offline too (AC-05, AC-07, AC-12)', async ({
    page,
    context,
  }) => {
    // A long journey (offline, sync, upload): more time when the whole suite runs at once.
    test.slow();
    const s = await setup(page);
    const day = aMonday();
    const job = await apiCall<{ id: string; number: string }>(page, 'POST', '/jobs', {
      customerId: s.customerId,
      siteId: s.siteId,
      title: 'Window cleaning',
      scheduledStart: at(day, '09:00'),
      scheduledEnd: at(day, '11:00'),
      assigneeIds: [s.userId],
      tasks: ['Mop floors'],
      requiredEvidence: [{ type: 'photo', minimumCount: 1, visibility: 'internal' }],
    });

    await page.goto(`/staff/jobs/${job.id}`);
    await expect(page.getByRole('link', { name: 'Directions' })).toHaveAttribute(
      'href',
      /google\.com\/maps/,
    );
    await page.getByRole('button', { name: 'Accept job' }).click();
    await expect(page.getByTestId('job-status')).toContainText('Accepted');
    await page.getByRole('button', { name: 'Start work' }).click();
    await expect(page.getByTestId('job-status')).toContainText('In progress');

    // Required work blocks submitting (AC-07).
    await page.getByRole('button', { name: 'Submit work' }).click();
    await expect(
      page
        .getByRole('region', { name: 'What to do' })
        .getByText('This job cannot be submitted yet:'),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'What to do' }).getByText('Task not done: Mop floors'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('checkbox', { name: 'Mop floors' }).click();
    await expect(page.getByRole('checkbox', { name: 'Mop floors' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // No signal: the change waits on the phone, visibly, and is sent on reconnect (AC-12).
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByLabel('Reason (optional)').fill('Waiting for the ladder');
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(
      page.getByText('Saved on this phone. It will be sent as soon as you are back online.'),
    ).toBeVisible();
    await expect(page.getByTestId('sync-status')).toContainText('1 change is saved on this phone');
    await context.setOffline(false);
    await expect
      .poll(
        async () => (await apiCall<{ status: string }>(page, 'GET', `/jobs/${job.id}`)).status,
        { timeout: 15_000 },
      )
      .toBe('ON_HOLD');

    await page.reload();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('job-status')).toContainText('In progress');

    // Evidence from the phone, with the server's own receipt time and hash (AC-05, AC-06).
    await page.goto(`/staff/jobs/${job.id}/capture`);
    // The page is ready once its buttons are enabled.
    await expect(page.getByRole('button', { name: 'Choose file' })).toBeEnabled();
    await page
      .getByTestId('evidence-file')
      .setInputFiles({ name: 'lobby.png', mimeType: 'image/png', buffer: PNG });
    await page.getByLabel('Caption (optional)').fill('Lobby after');
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByText(/1 file saved/)).toBeVisible();
    await expect
      .poll(
        async () => (await apiCall<unknown[]>(page, 'GET', `/jobs/${job.id}/evidence`)).length,
        { timeout: 15_000 },
      )
      .toBe(1);

    await page.goto(`/staff/jobs/${job.id}`);
    await page.getByRole('button', { name: 'Submit work' }).click();
    await expect(page.getByTestId('job-status')).toContainText('Submitted');
    await waitForTitle(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);

    // The manager's evidence page shows what the server recorded apart from what the device said.
    await page.goto(`/app/jobs/${job.id}/evidence`);
    const item = page.getByTestId('evidence-item');
    await expect(item).toContainText('Recorded by WorkProof');
    await expect(item).toContainText('Fingerprint (SHA-256)');
    await expect(item).toContainText('Not verified');
    await waitForTitle(page);
    const evidenceA11y = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(evidenceA11y.violations.map((v) => v.id)).toEqual([]);

    // Notifications: the bell leads to the inbox.
    await page.goto('/app/notifications');
    await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  });

  test('job types and versioned checklists are set up in settings (F6)', async ({ page }) => {
    const name = `Deep clean ${Date.now()}`;
    await page.goto('/app/settings/checklists');
    await page.getByRole('button', { name: 'New checklist' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Item 1', { exact: true }).fill('Wipe counters');
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByLabel('Item 2', { exact: true }).fill('Fridge temperature');
    await page.getByLabel('Answer').nth(1).selectOption('NUMBER');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(name)).toBeVisible();
    await expect(page.getByText('Version 1 · 2 items')).toBeVisible();

    await page.goto('/app/settings/job-types');
    await page.getByRole('button', { name: 'New job type' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Approval').selectOption('SUPERVISOR');
    await page.getByLabel('Checklist').selectOption({ label: name });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(`checklist: ${name}`)).toBeVisible();
  });
});

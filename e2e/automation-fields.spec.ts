import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiCall } from './helpers';

/**
 * Extra fields (spec §9) and workflow automation rules (spec §17) in the
 * browser. Everything made here is archived or deleted at the end, because the
 * signed-in company is shared with the other browser tests.
 */

function futureSlot() {
  const start = new Date(Date.UTC(2032, 0, 5, 3, 30));
  start.setUTCDate(start.getUTCDate() + Math.floor(Math.random() * 3000));
  return {
    scheduledStart: start.toISOString(),
    scheduledEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
  };
}

test('an extra job field is added in settings and filled in on a job', async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = randomUUID().slice(0, 8);
  const label = `Gate code ${stamp}`;

  await page.goto('/app/settings/fields');
  const jobs = page.getByRole('region', { name: 'Job fields' });
  await jobs.getByRole('button', { name: 'Add field' }).click();
  await jobs.getByLabel('Field name').fill(label);
  await jobs.getByRole('button', { name: 'Save' }).click();
  await expect(jobs.getByText(label)).toBeVisible();

  const customer = await apiCall(page, 'POST', '/customers', {
    customerType: 'BUSINESS',
    name: `Fields test ${stamp}`,
  });
  const job = await apiCall(page, 'POST', '/jobs', {
    customerId: customer.id,
    title: `Fields job ${stamp}`,
    ...futureSlot(),
  });

  await page.goto(`/app/jobs/${job.id}`);
  const extra = page.getByRole('region', { name: 'Extra details' });
  await extra.getByRole('button', { name: 'Edit' }).click();
  await extra.getByLabel(label).fill('4521#');
  await extra.getByRole('button', { name: 'Save' }).click();
  await expect(extra.getByText('4521#')).toBeVisible();

  // Archive it again so other tests' forms stay as they were.
  const fields = await apiCall<{ id: string; label: string }[]>(page, 'GET', '/custom-fields');
  const made = fields.find((f) => f.label === label)!;
  await apiCall(page, 'PATCH', `/custom-fields/${made.id}`, { archived: true });
});

test('an automation rule is built, tested, runs on a new job and is deleted', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = randomUUID().slice(0, 8);
  const name = `Safety check ${stamp}`;
  const task = `Check the ladder ${stamp}`;

  await page.goto('/app/settings/automations');
  // A job to test the rule against (the rule does not exist yet, so nothing runs for it).
  const customer = await apiCall(page, 'POST', '/customers', {
    customerType: 'BUSINESS',
    name: `Automation test ${stamp}`,
  });
  await apiCall(page, 'POST', '/jobs', {
    customerId: customer.id,
    title: `Gutter clean ${stamp}`,
    ...futureSlot(),
  });

  await page.getByRole('button', { name: 'New rule' }).click();
  await page.getByLabel('Rule name').fill(name);
  await page.getByLabel('When this happens').selectOption('job.created');
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Condition 1: field').selectOption('title');
  await page.getByLabel('Condition 1: comparison').selectOption('contains');
  await page.getByLabel('Condition 1: value').fill(stamp);
  await page.getByLabel('Action 1', { exact: true }).selectOption('add_task');
  await page.getByLabel('Task', { exact: true }).fill(task);

  // Dry run: says what would happen, changes nothing.
  await page.getByRole('button', { name: 'Test on a real record' }).click();
  await expect(page.getByText('This was only a test: nothing was changed or sent.')).toBeVisible();

  await page.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByText(name)).toBeVisible();

  const job = await apiCall(page, 'POST', '/jobs', {
    customerId: customer.id,
    title: `Roof repair ${stamp}`,
    ...futureSlot(),
  });

  // The API checks for new events every few seconds.
  await expect
    .poll(
      async () =>
        (await apiCall<{ tasks: { title: string }[] }>(page, 'GET', `/jobs/${job.id}`)).tasks.map(
          (t) => t.title,
        ),
      { timeout: 60_000, intervals: [2_000] },
    )
    .toContain(task);

  // The run is in the rule's history.
  await page.reload();
  const card = page.getByRole('listitem').filter({ hasText: name });
  await card.getByRole('button', { name: 'History' }).click();
  await expect(card.getByText('Done')).toBeVisible();

  await card.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(name)).toHaveCount(0);
});

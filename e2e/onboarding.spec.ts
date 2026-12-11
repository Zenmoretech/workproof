import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { PASSWORD, SIGNED_OUT, apiCall, newCompany } from './helpers';

/**
 * Onboarding: invite a user who joins and sees only what their role allows, and
 * another company that cannot open these records (AC-01, AC-02, AC-11).
 * Registration, the checklist, sign-in and sign-out are covered in identity.spec.ts (F1).
 */
test.describe('onboarding', () => {
  test.skip(({ isMobile }) => isMobile, 'run once, on desktop');

  test('owner invites a dispatcher who accepts and sees only permitted pages', async ({
    page,
    browser,
  }) => {
    const email = `dispatcher-${Date.now()}@example.com`;
    await page.goto('/app/settings/users');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Role').selectOption({ label: 'Dispatcher' });
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();

    // Stands in for the emailed link (browser tests cannot read email).
    const token = execFileSync(process.execPath, ['e2e/support/invite-link.mjs', email], {
      encoding: 'utf8',
      env: process.env,
    }).trim();

    const context = await browser.newContext({ storageState: SIGNED_OUT });
    const invitee = await context.newPage();
    await invitee.goto(`/invite/${token}`);
    await expect(invitee.getByText(/invited .* to join as Dispatcher/)).toBeVisible();
    await invitee.getByLabel('Your full name').fill('Dana Dispatcher');
    await invitee.getByLabel('Choose a password').fill(PASSWORD);
    await invitee.getByRole('checkbox').check();
    await invitee.getByRole('button', { name: 'Join company' }).click();
    await invitee.waitForURL(/\/app\//, { timeout: 15_000 });

    // A dispatcher plans the work: dispatch and jobs, but no money, reports or settings.
    const nav = invitee.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link', { name: 'Dispatch' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Jobs' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Invoices' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Reports' })).toHaveCount(0);
    // The server refuses too: hiding a link is not authorisation (spec §3).
    await expect(apiCall(invitee, 'GET', '/invoices')).rejects.toThrow(/403/);
    await expect(apiCall(invitee, 'POST', '/users', { email: 'x@example.com' })).rejects.toThrow(
      /403|400/,
    );
    await context.close();
  });

  test('a user from another company cannot open these records (AC-02)', async ({
    page,
    browser,
  }) => {
    await page.goto('/app/overview');
    const customer = await apiCall(page, 'POST', '/customers', {
      customerType: 'BUSINESS',
      name: `Private Client ${Date.now()}`,
    });
    const invoice = await apiCall(page, 'POST', '/invoices', {
      customerId: customer.id,
      lines: [{ description: 'Secret work', quantity: '1', unitPrice: '100', taxRate: '0' }],
    });
    const project = await apiCall(page, 'POST', '/projects', {
      customerId: customer.id,
      name: 'Private project',
    });

    // A second company, in its own browser.
    const context = await browser.newContext({ storageState: SIGNED_OUT });
    const other = await context.newPage();
    await other.goto('/login');
    await apiCall(other, 'POST', '/auth/register', newCompany());

    for (const path of [
      `/customers/${customer.id}`,
      `/customers/${customer.id}/history`,
      `/invoices/${invoice.id}`,
      `/projects/${project.id}`,
    ]) {
      await expect(apiCall(other, 'GET', path), path).rejects.toThrow(/404/);
    }
    // Lists never include the first company's records either.
    const customers = await apiCall<{ id: string }[]>(other, 'GET', '/customers');
    expect(customers.map((c) => c.id)).not.toContain(customer.id);
    // And the page shows "not found", not the record.
    await other.goto(`/app/customers/${customer.id}`);
    await expect(other.getByText(customer.id)).toHaveCount(0);
    await expect(other.getByText('Private Client')).toHaveCount(0);
    await context.close();
  });
});

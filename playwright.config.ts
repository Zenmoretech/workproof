import { cpus } from 'node:os';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (plan: e2e/, spec §21). Run against production builds of the
 * web app and the API, on a desktop and a phone-sized browser.
 *
 *   pnpm build && pnpm e2e
 *
 * The API needs a migrated, seeded database (DATABASE_URL). Set PW_CHANNEL=msedge
 * (or chrome) to use an installed browser instead of downloading Chromium
 * (`pnpm e2e:install`).
 */
const channel = process.env.PW_CHANNEL || undefined;
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
export const OWNER_STATE = 'e2e/.auth/owner.json';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Half the CPU cores, at most 8: the web app, API and database share the machine
  // with the browsers, accessibility checks are heavy, and the local test database
  // answers one query at a time. More workers caused time-outs.
  workers: Math.max(1, Math.min(8, Math.floor(cpus().length / 2))),
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    // Registers one company and saves its owner's sign-in for the other tests.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'desktop',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], channel, storageState: OWNER_STATE },
    },
    {
      name: 'mobile',
      dependencies: ['setup'],
      use: { ...devices['Pixel 7'], channel, storageState: OWNER_STATE },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'pnpm --filter @workproof/api start',
          url: 'http://localhost:4000/api/v1/health',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          // Every test signs up its own company from the same address.
          // AI_PROVIDER=mock: the development model, so no AI key or network is needed.
          env: { RATE_LIMIT_SCALE: '100', EMAIL_TRANSPORT: 'log', AI_PROVIDER: 'mock' },
        },
        {
          command: 'pnpm --filter @workproof/web start',
          url: `${baseURL}/login`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          // Run the website exactly as in production, even when CI sets NODE_ENV=test.
          env: { NODE_ENV: 'production' },
        },
      ],
});

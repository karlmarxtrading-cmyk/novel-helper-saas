import { defineConfig } from '@playwright/test'

/**
 * End-to-end acceptance tests against the production build, in a real browser.
 *
 *   npm run test:e2e
 *
 * Uses Playwright's Chromium (`npx playwright install chromium`), or the
 * browser at NOVEL_HELPER_CHROMIUM if that variable is set.
 */
const PORT = 4179
const executablePath = process.env.NOVEL_HELPER_CHROMIUM

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  fullyParallel: true,
  // Each test gets a fresh browser context, and with it an empty local vault.
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 1440, height: 900 },
    browserName: 'chromium',
    launchOptions: executablePath ? { executablePath } : {},
    acceptDownloads: true,
  },
  webServer: {
    // The production build, served with the production response headers (CSP included).
    command: `npm run build && node scripts/serve-dist.mjs ${PORT}`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})

import { defineConfig } from '@playwright/test'
import { BASE, PORT } from './env.mjs'

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.mjs/,
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  globalSetup: './global-setup.mjs',
  use: {
    baseURL: BASE,
    browserName: 'chromium',
    viewport: { width: 1440, height: 900 },
    launchOptions: process.env.NOVEL_HELPER_CHROMIUM ? { executablePath: process.env.NOVEL_HELPER_CHROMIUM } : {},
    trace: 'retain-on-failure',
  },
  webServer: { command: 'node serve.mjs', port: PORT, reuseExistingServer: false, timeout: 60_000 },
})

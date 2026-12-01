import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './browser-tests',
  workers: 1,
  timeout: 45000,
  use: { baseURL: 'http://127.0.0.1:4179', viewport: { width: 1440, height: 900 } },
  projects: [
    { name: 'Chrome', use: { channel: 'chrome' } },
    { name: 'Edge', use: { channel: 'msedge' } },
  ],
  webServer: { command: 'node browser-tests/server.mjs', url: 'http://127.0.0.1:4179/api/health' },
});

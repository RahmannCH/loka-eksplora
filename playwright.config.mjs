import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.mjs/,
  timeout: 30_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:49271',
    trace: 'off'
  },
  webServer: {
    command: 'node scripts/dev-server.mjs --dist',
    port: 49271,
    env: {
      PORT: '49271'
    },
    reuseExistingServer: false,
    timeout: 15_000
  }
});

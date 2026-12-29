import { defineConfig } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const PW_STORE_DIR = path.resolve('test-results/.pw-store');
if (!process.env.PW_STORE_INITIALIZED) {
  rmSync(PW_STORE_DIR, { recursive: true, force: true });
  mkdirSync(PW_STORE_DIR, { recursive: true });
  process.env.PW_STORE_INITIALIZED = '1';
}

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
      PORT: '49271',
      LOKA_LOCAL_STORE_DIR: PW_STORE_DIR
    },
    reuseExistingServer: false,
    timeout: 15_000
  }
});

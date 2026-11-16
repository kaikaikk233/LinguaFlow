import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5174'
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  reporter: 'list',
  use: { baseURL, channel: process.env.PLAYWRIGHT_CHANNEL || undefined, trace: 'retain-on-failure' },
  webServer: {
    command: 'node server/index.mjs --dev', url: baseURL,
    env: { PORT: '5174', AI_BASE_URL: '', AI_API_KEY: '', AI_MODEL: '' },
  },
})

import { defineConfig } from '@playwright/test'

const port = process.env.PLAYWRIGHT_PORT || '5174'
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  reporter: 'list',
  use: { baseURL, channel: process.env.PLAYWRIGHT_CHANNEL || undefined, trace: 'retain-on-failure' },
  webServer: {
    command: 'node server/index.mjs --dev', url: baseURL,
    env: { PORT: port, AI_BASE_URL: '', AI_API_KEY: '', AI_MODEL: '', LINGUAFLOW_CATALOG_FILE: 'test-results/catalog.json' },
  },
})

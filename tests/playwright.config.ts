import { defineConfig } from '@playwright/test'
// The built client in front of a running stack (node dev.ts --no-web). BASE may be a deployed address.
const base = process.env.BASE ?? 'http://localhost:5173'
export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', fullyParallel: true, workers: process.env.CI ? 2 : 4, timeout: 45_000, reporter: 'list', outputDir: '../.playwright', forbidOnly: !!process.env.CI, retries: 0,
  use: { baseURL: base, channel: process.env.CI ? undefined : 'chrome', viewport: { width: 1280, height: 800 }, trace: 'retain-on-failure', permissions: ['clipboard-read', 'clipboard-write'] },
  // frame times are only honest with the machine to themselves
  projects: [{ name: 'journeys', testIgnore: 'load.spec.ts' }, { name: 'load', testMatch: 'load.spec.ts', dependencies: ['journeys'] }],
  webServer: process.env.BASE ? undefined : { command: 'pnpm --filter @mirro/web build && pnpm --filter @mirro/web exec vite preview --strictPort', url: base + '/login', reuseExistingServer: true, timeout: 60_000 },
})

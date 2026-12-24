import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], root: '.', testTimeout: 30_000, sequence: { concurrent: true }, maxConcurrency: 8 } })

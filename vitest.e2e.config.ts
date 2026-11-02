import { defineConfig } from 'vitest/config'

// Talks to real GitHub. Run explicitly with `pnpm test:e2e`, never in `pnpm test`.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
})

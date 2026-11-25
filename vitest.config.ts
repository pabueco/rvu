import { fileURLToPath } from 'node:url'
import { defineVitestProject } from '@nuxt/test-utils/config'
import { configDefaults, defineConfig } from 'vitest/config'

const alias = {
  '@core': fileURLToPath(new URL('./core', import.meta.url)),
  '@adapters': fileURLToPath(new URL('./adapters', import.meta.url)),
  '~': fileURLToPath(new URL('./app', import.meta.url)),
}

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          include: ['core/**/*.test.ts', 'adapters/**/*.test.ts', 'app/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'app/scenarios/**'],
          environment: 'node',
        },
      },
      await defineVitestProject({
        test: {
          name: 'scenarios',
          include: ['app/scenarios/**/*.test.ts'],
          environment: 'nuxt',
          environmentOptions: { nuxt: { domEnvironment: 'jsdom' } },
          setupFiles: ['app/scenarios/harness/setup.ts'],
        },
      }),
    ],
    // Vue says this about the root of the scenarios' Nuxt test app, which they never render.
    onConsoleLog: log => !log.includes('<Suspense> is an experimental feature'),
    coverage: {
      provider: 'v8',
      include: ['core/**', 'adapters/**', 'app/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts', 'app/scenarios/**', 'adapters/github/fakeTransport.ts'],
      reporter: ['text-summary', 'text'],
    },
  },
})

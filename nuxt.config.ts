import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  ssr: false,
  telemetry: false,
  modules: ['@nuxt/ui', '@nuxt/eslint', '@nuxtjs/storybook'],
  // A tsconfig turns on the type-aware rules. Prettier owns formatting, so the
  // stylistic rules stay off.
  eslint: { config: { typescript: { tsconfigPath: './tsconfig.json' } } },
  // Only .vue files are components; Nuxt would otherwise register every .ts file in here too.
  components: [{ path: '~/components', extensions: ['vue'] }],
  css: ['~/assets/css/main.css'],
  // Everything has to work offline: no remote fonts, icons bundled at build time.
  ui: {
    fonts: false,
    theme: { colors: ['primary', 'secondary', 'success', 'info', 'warning', 'caution', 'error', 'draft'] },
  },
  icon: {
    provider: 'none',
    fallbackToApi: false,
    clientBundle: {
      scan: true,
      // The scan doesn't read `.ts` files, so icons named only there go here.
      icons: [
        'lucide:clipboard-check',
        'lucide:git-pull-request-draft',
        'lucide:git-pull-request',
        'lucide:git-pull-request-arrow',
        'lucide:git-merge',
        'lucide:git-pull-request-closed',
        'lucide:circle-minus',
        'lucide:circle-arrow-out-up-right',
        'lucide:circle-pause',
        'lucide:inbox',
        'lucide:triangle-alert',
        'lucide:file-pen-line',
        'lucide:play',
        'lucide:square-terminal',
        'lucide:square-arrow-out-up-right',
        'lucide:download',
        'lucide:message-circle-question',
        'lucide:check-check',
      ],
    },
  },
  alias: {
    '@core': fileURLToPath(new URL('./core', import.meta.url)),
    '@adapters': fileURLToPath(new URL('./adapters', import.meta.url)),
  },
  typescript: {
    // Catches a misspelled component, which would otherwise render as nothing.
    tsConfig: {
      vueCompilerOptions: { checkUnknownComponents: true },
      // Nuxt only includes app/, so core/ and adapters/ were checked only where
      // the app imports them. Tests and their fakes were never checked at all.
      include: ['../core/**/*', '../adapters/**/*', '../tests/**/*', '../vitest*.config.ts', '../.storybook/**/*'],
    },
  },
  devServer: { host: '127.0.0.1', port: 1420 },
  ignore: ['**/src-tauri/**'],
  vite: {
    clearScreen: false,
    server: { strictPort: true },
  },
})

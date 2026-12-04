import prettier from 'eslint-config-prettier/flat'
import storybook from 'eslint-plugin-storybook'
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  { ignores: ['src-tauri/target', 'src-tauri/gen'] },
  {
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      // Numbers read fine in a template, and the code builds paths and keys from them everywhere.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // `() => emit('close')` is clear enough. Braces around every handler add nothing.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    // Fakes implement async interfaces with plain values, and `async` says so.
    files: ['**/*.test.ts', 'tests/**', 'adapters/github/fakeTransport.ts', 'core/testing/history.ts', '.storybook/**'],
    rules: { '@typescript-eslint/require-await': 'off' },
  },
  {
    // Layer boundaries from docs/ARCHITECTURE.md. Core stays pure, so it can't
    // reach adapters, the UI, Vue, or the Tauri runtime.
    files: ['core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@adapters/*', '@adapters', '~/*', '@/*', '#*'],
              message: 'core/ must not depend on adapters or the app.',
            },
            { group: ['**/adapters/**', '**/app/**'], message: 'core/ must not depend on adapters or the app.' },
            {
              group: ['vue', 'vue/*', '@tauri-apps/*', 'nuxt', 'nuxt/*'],
              message: 'core/ must stay free of UI and platform code.',
            },
          ],
        },
      ],
    },
  },
  {
    // Adapters implement core's interfaces. They never touch the UI.
    files: ['adapters/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['~/*', '@/*', '#*', '**/app/**'], message: 'adapters/ must not depend on the app.' },
            { group: ['vue', 'vue/*', 'nuxt', 'nuxt/*'], message: 'adapters/ must stay free of UI code.' },
          ],
        },
      ],
    },
  },
  ...storybook.configs['flat/recommended'],
  {
    // Typed lint can't read a .vue file's types, so a story's args look unresolved to it.
    // `pnpm typecheck` checks stories with vue-tsc, which can.
    files: ['**/*.stories.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
  // Last, so it switches off every rule that would fight Prettier.
  prettier,
)

import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['.nuxt', '.output', 'node_modules', 'src-tauri/target', 'src-tauri/gen'] },
  ...tseslint.configs.recommended,
  {
    // Layer boundaries from docs/ARCHITECTURE.md. Core stays pure, so it can't
    // reach adapters, the UI, Vue, or the Tauri runtime.
    files: ['core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@adapters/*', '@adapters', '~/*', '@/*', '#*'], message: 'core/ must not depend on adapters or the app.' },
          { group: ['**/adapters/**', '**/app/**'], message: 'core/ must not depend on adapters or the app.' },
          { group: ['vue', 'vue/*', '@tauri-apps/*', 'nuxt', 'nuxt/*'], message: 'core/ must stay free of UI and platform code.' },
        ],
      }],
    },
  },
  {
    // Adapters implement core's interfaces. They never touch the UI.
    files: ['adapters/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['~/*', '@/*', '#*', '**/app/**'], message: 'adapters/ must not depend on the app.' },
          { group: ['vue', 'vue/*', 'nuxt', 'nuxt/*'], message: 'adapters/ must stay free of UI code.' },
        ],
      }],
    },
  },
)

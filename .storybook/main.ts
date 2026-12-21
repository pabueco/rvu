import { defineMain } from '@storybook-vue/nuxt/node'
import { stubPlatform } from './platform/plugin.ts'

export default defineMain({
  stories: [{ directory: '../app/components', files: '**/*.stories.ts', titlePrefix: '' }],
  addons: ['@storybook/addon-a11y', '@storybook/addon-docs'],
  framework: '@storybook-vue/nuxt',
  // Its docs don't know the components (no manifest), and its worker's file watching runs
  // out of watchers on a busy machine, which fails the whole build.
  features: { docgenServer: false },
  viteFinal(config) {
    config.plugins = [...(config.plugins ?? []), stubPlatform()]
    // The framework pre-bundles only what's listed, and the documents' markdown pipeline imports CommonJS (`extend`, `debug`, `format`).
    const markdown = [
      'unified',
      'remark-parse',
      'remark-frontmatter',
      'remark-gfm',
      'remark-rehype',
      'rehype-slug',
      'rehype-stringify',
    ]
    const include = [...(config.optimizeDeps?.include ?? []), ...markdown]
    config.optimizeDeps = { ...config.optimizeDeps, include }
    return config
  },
})

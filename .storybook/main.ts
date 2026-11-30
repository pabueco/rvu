import { defineMain } from '@storybook-vue/nuxt/node'
import { stubPlatform } from './platform/plugin.ts'

export default defineMain({
  stories: [{ directory: '../app/components', files: '**/*.stories.ts', titlePrefix: '' }],
  addons: ['@storybook/addon-a11y', '@storybook/addon-docs'],
  framework: '@storybook-vue/nuxt',
  viteFinal(config) {
    config.plugins = [...(config.plugins ?? []), stubPlatform()]
    return config
  },
})

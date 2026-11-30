import addonA11y from '@storybook/addon-a11y'
import addonDocs from '@storybook/addon-docs'
import { definePreview } from '@storybook-vue/nuxt'
import { h } from 'vue'
import { UApp } from '#components'
import { useColorMode } from '#imports'

export default definePreview({
  addons: [addonA11y(), addonDocs()],
  globalTypes: {
    theme: {
      description: 'Light or dark',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    // What app.vue puts around everything: toasts, tooltips and modals need it.
    (story, { globals }) => ({
      setup() {
        useColorMode().preference = globals.theme === 'dark' ? 'dark' : 'light'
        return () => h(UApp, { tooltip: { delayDuration: 400 } }, () => h(story()))
      },
    }),
  ],
})

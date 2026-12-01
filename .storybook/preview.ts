import addonA11y from '@storybook/addon-a11y'
import addonDocs from '@storybook/addon-docs'
import { definePreview } from '@storybook-vue/nuxt'
import { h, watchEffect } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { useColorMode } from '#imports'
import { prListDensityPreference } from '~/composables/preferences/settings'
import { installStoryServices } from './services'
import { resetPreferences, resetWorkspace } from './workspace'

installStoryServices()

/**
 * Preferences reset when another story opens. A toolbar or Controls change renders the same
 * story again, and resetting then would throw away what its seed set.
 */
let preferencesResetFor: string | null = null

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
    density: {
      description: 'How tightly PR lists pack',
      toolbar: {
        title: 'Density',
        icon: 'component',
        items: [
          { value: 'default', title: 'Comfortable' },
          { value: 'compact', title: 'Compact' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light', density: 'default' },
  beforeEach: async ({ id }) => {
    if (id === preferencesResetFor) return
    preferencesResetFor = id
    await resetPreferences()
  },
  decorators: [
    // What app.vue puts around everything (toasts, tooltips and modals need it), over a fresh
    // workspace. Seeds from the meta and the story apply inside this, after the reset.
    (story, { globals }) => ({
      setup() {
        resetWorkspace()
        // The story stays mounted when the toolbar changes, and `globals` is reactive.
        watchEffect(() => {
          useColorMode().preference = globals.theme === 'dark' ? 'dark' : 'light'
          void prListDensityPreference.set(globals.density === 'compact' ? 'compact' : 'default')
        })
        return () => h(UApp, { tooltip: { delayDuration: 400 } }, () => h(story()))
      },
    }),
  ],
})

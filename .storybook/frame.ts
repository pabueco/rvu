import type { Decorator } from '@storybook-vue/nuxt'
import { h } from 'vue'

/** A box the size the app gives the component, such as the sidebar's column. */
export function inFrame(classes: string): Decorator {
  return story => () =>
    h('div', { class: `flex flex-col overflow-hidden border border-default ${classes}` }, [h(story())])
}

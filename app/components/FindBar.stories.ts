import { h } from 'vue'
import type { Decorator } from '@storybook-vue/nuxt'
import { useFind } from '~/composables/useFind'
import preview from '../../.storybook/preview'
import { withWorkspace } from '../../.storybook/workspace'
import FindBar from './FindBar.vue'

const meta = preview.meta({
  component: FindBar,
  parameters: { layout: 'fullscreen' },
})

/** The bar under some text to search, as it sits under the page in the app. */
const underText: Decorator = story => () =>
  h('div', { class: 'flex w-[640px] flex-col gap-4 p-6' }, [
    h(
      'p',
      { class: 'text-sm' },
      'The sync will retry after a failure. If the second retry fails too, it waits longer before the last retry.',
    ),
    h(story()),
  ])

const searching = (query: string) =>
  withWorkspace({
    setup: () => {
      const find = useFind()

      find.open.value = true
      find.query.value = query
    },
  })

export const Empty = meta.story({ decorators: [searching(''), underText] })

export const Matches = meta.story({ decorators: [searching('retry'), underText] })

export const NoMatches = meta.story({ decorators: [searching('xyz'), underText] })

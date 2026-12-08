import { h } from 'vue'
import preview from '../../.storybook/preview'
import StackPlace from './StackPlace.vue'

const meta = preview.meta({
  component: StackPlace,
  args: { place: 2, pr: { number: 42, title: 'Refresh tokens before they expire' } },
})

export const InAList = meta.story()

export const OnTheOpenThread = meta.story({
  decorators: [story => () => h('div', { class: 'list-item-selected inline-flex rounded-md p-2' }, [h(story())])],
})

export const AsALink = meta.story({ args: { openable: true } })

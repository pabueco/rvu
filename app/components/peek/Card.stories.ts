import preview from '../../../.storybook/preview'
import Card from './Card.vue'

const meta = preview.meta({ component: Card })

export const Loading = meta.story({ args: { peek: { kind: 'loading' } } })

export const Failed = meta.story({
  args: { peek: { kind: 'failed', message: 'Couldn’t load this PR. It may be private or deleted.' } },
})

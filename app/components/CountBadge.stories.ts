import preview from '../../.storybook/preview'
import CountBadge from './CountBadge.vue'

const meta = preview.meta({ component: CountBadge })

export const One = meta.story({ args: { count: 1 } })
export const Many = meta.story({ args: { count: 128 } })

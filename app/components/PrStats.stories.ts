import preview from '../../.storybook/preview'
import PrStats from './PrStats.vue'

const meta = preview.meta({ component: PrStats })

export const Small = meta.story({ args: { stats: { additions: 12, deletions: 3, changedFiles: 2 } } })
export const Large = meta.story({ args: { stats: { additions: 2480, deletions: 1312, changedFiles: 64 } } })
export const OneFile = meta.story({ args: { stats: { additions: 4, deletions: 1, changedFiles: 1 }, hideFiles: true } })
export const NotLoaded = meta.story({ args: { stats: null } })

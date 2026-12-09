import preview from '../../.storybook/preview'
import ThreadCounts from './ThreadCounts.vue'

const meta = preview.meta({ component: ThreadCounts })

export const WaitingOnYou = meta.story({ args: { needsYou: 2, unresolved: 0 } })
export const Unresolved = meta.story({ args: { needsYou: 0, unresolved: 3 } })
export const Both = meta.story({ args: { needsYou: 2, unresolved: 3 } })

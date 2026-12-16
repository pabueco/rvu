import preview from '../../.storybook/preview'
import StateBadge from './StateBadge.vue'

const meta = preview.meta({ component: StateBadge })

export const NeedsYou = meta.story({ args: { state: 'needs_you' } })
export const Pending = meta.story({ args: { state: 'pending' } })
export const Waiting = meta.story({ args: { state: 'waiting' } })
export const Addressed = meta.story({ args: { state: 'addressed' } })
export const Quiet = meta.story({ args: { state: 'quiet' } })
export const Done = meta.story({ args: { state: 'done' } })
export const Resolved = meta.story({ args: { state: 'resolved' } })

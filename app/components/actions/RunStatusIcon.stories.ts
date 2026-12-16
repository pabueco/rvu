import preview from '../../../.storybook/preview'
import RunStatusIcon from './RunStatusIcon.vue'

const meta = preview.meta({ component: RunStatusIcon })

export const Running = meta.story({ args: { status: 'running' } })
export const NeedsYou = meta.story({ args: { status: 'needs_you' } })
export const Idle = meta.story({ args: { status: 'idle' } })
export const Succeeded = meta.story({ args: { status: 'succeeded' } })
export const Failed = meta.story({ args: { status: 'failed' } })
export const Cancelled = meta.story({ args: { status: 'cancelled' } })
export const Interrupted = meta.story({ args: { status: 'interrupted' } })

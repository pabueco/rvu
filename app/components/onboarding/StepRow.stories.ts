import preview from '../../../.storybook/preview'
import StepRow from './StepRow.vue'

const meta = preview.meta({ component: StepRow })

export const GitHub = meta.story({ args: { current: 'github' } })
export const Repos = meta.story({ args: { current: 'repos' } })
export const FirstSync = meta.story({ args: { current: 'sync' } })

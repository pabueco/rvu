import preview from '../../.storybook/preview'
import StackSignals from './StackSignals.vue'

const meta = preview.meta({ component: StackSignals })

export const AllClear = meta.story({ args: { signals: { failing: 0, conflicts: 0, openThreads: 0 } } })
export const OpenThreads = meta.story({ args: { signals: { failing: 0, conflicts: 0, openThreads: 3 } } })
export const Everything = meta.story({ args: { signals: { failing: 2, conflicts: 1, openThreads: 4 } } })

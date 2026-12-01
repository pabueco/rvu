import preview from '../../.storybook/preview'
import PrGlyph from './PrGlyph.vue'

const meta = preview.meta({ component: PrGlyph })

export const YourMove = meta.story({ args: { tone: 'action' } })
export const ApprovedButYourMove = meta.story({ args: { tone: 'action', approved: true } })
export const ReadyToMerge = meta.story({ args: { tone: 'ready' } })
export const Waiting = meta.story({ args: { tone: 'waiting' } })
export const Blocked = meta.story({ args: { tone: 'blocked' } })
export const Done = meta.story({ args: { tone: 'done' } })
export const Draft = meta.story({ args: { tone: 'draft' } })
export const Unknown = meta.story({ args: { tone: null } })

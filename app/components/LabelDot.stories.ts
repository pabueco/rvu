import preview from '../../.storybook/preview'
import LabelDot from './LabelDot.vue'

const meta = preview.meta({ component: LabelDot })

export const Violet = meta.story({ args: { color: '7057ff' } })
/** The ring keeps a white label visible on the light theme. */
export const White = meta.story({ args: { color: 'ffffff' } })
/** And a near-black one on the dark theme. */
export const Black = meta.story({ args: { color: '111111' } })

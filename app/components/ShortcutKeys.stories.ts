import preview from '../../.storybook/preview'
import ShortcutKeys from './ShortcutKeys.vue'

const meta = preview.meta({ component: ShortcutKeys })

export const OneKey = meta.story({ args: { keys: 'J' } })
export const Chord = meta.story({ args: { keys: 'Mod+Enter' } })
export const Sequence = meta.story({ args: { keys: ['G', 'I'] } })

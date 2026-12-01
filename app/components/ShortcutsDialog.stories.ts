import preview from '../../.storybook/preview'
import ShortcutsDialog from './ShortcutsDialog.vue'

const meta = preview.meta({ component: ShortcutsDialog, parameters: { layout: 'fullscreen' } })

export const Open = meta.story({ args: { open: true } })

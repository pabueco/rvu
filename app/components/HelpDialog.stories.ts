import preview from '../../.storybook/preview'
import HelpDialog from './HelpDialog.vue'

const meta = preview.meta({ component: HelpDialog, parameters: { layout: 'fullscreen' } })

export const Open = meta.story({ args: { open: true } })

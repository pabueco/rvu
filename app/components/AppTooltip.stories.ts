import preview from '../../.storybook/preview'
import { h } from 'vue'
import UButton from '@nuxt/ui/components/Button.vue'
import AppTooltip from './AppTooltip.vue'

// Tooltips open on hover, so this shows the trigger; hover it to see the tooltip.
const meta = preview.meta({
  component: AppTooltip,
  render: args => () =>
    h(AppTooltip, args, () => h(UButton, { label: 'Hover me', variant: 'outline', color: 'neutral' })),
})

export const Text = meta.story({ args: { text: 'Copy the link' } })
export const WithShortcut = meta.story({ args: { shortcut: 'nextThread' } })
export const SeveralShortcuts = meta.story({ args: { text: 'UI zoom', shortcut: ['zoomIn', 'zoomOut', 'zoomReset'] } })

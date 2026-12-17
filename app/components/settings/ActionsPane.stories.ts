import preview from '../../../.storybook/preview'
import { API, WEB, actions, checkOutAction } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import Dialog from './Dialog.vue'

const meta = preview.meta({
  component: Dialog,
  args: { open: true },
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      setup: () => void (useAppDialogs().settingsPane.value = 'actions'),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story()

export const PromptsAndCommands = meta.story({
  decorators: [withWorkspace({ setup: () => void actionsPreference.set([...actions, checkOutAction]) })],
})

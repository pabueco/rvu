import preview from '../../../.storybook/preview'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
import QuitDialog from './QuitDialog.vue'

const asking = (reason: 'quit' | 'update', running: number) =>
  withWorkspace({
    setup: () => void (useAppDialogs().stopRunsRequest.value = { running, reason, proceed: async () => {} }),
  })

const meta = preview.meta({ component: QuitDialog, parameters: { layout: 'fullscreen' } })

export const Quitting = meta.story({ decorators: [asking('quit', 2)] })
export const Updating = meta.story({ decorators: [asking('update', 1)] })

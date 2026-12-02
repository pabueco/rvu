import preview from '../../../.storybook/preview'
import type { Action } from '@core/actions/action'
import { API, WEB, actions } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
import EditDialog from './EditDialog.vue'

const editing = (action: Action | null) =>
  withWorkspace({ setup: () => void (useAppDialogs().actionEdit.value = { action }) })

const meta = preview.meta({
  component: EditDialog,
  decorators: [withWorkspace({ repos: [WEB, API] })],
  parameters: { layout: 'fullscreen' },
})

export const Adding = meta.story({ decorators: [editing(null)] })
export const Editing = meta.story({ decorators: [editing(actions[1]!)] })

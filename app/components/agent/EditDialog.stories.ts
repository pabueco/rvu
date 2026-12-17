import preview from '../../../.storybook/preview'
import type { Agent } from '@core/agents/agent'
import { agentWithoutTerminal, agents } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
import EditDialog from './EditDialog.vue'

const editing = (agent: Agent | null) =>
  withWorkspace({ setup: () => void (useAppDialogs().agentEdit.value = { agent }) })

const meta = preview.meta({
  component: EditDialog,
  parameters: { layout: 'fullscreen' },
})

export const NewAgent = meta.story({ decorators: [editing(null)] })
export const EditingAgent = meta.story({ decorators: [editing(agents[0]!)] })

/** Only the background commands are set: the example menu fills the empty terminal ones. */
export const WithoutTerminalCommands = meta.story({ decorators: [editing(agentWithoutTerminal)] })

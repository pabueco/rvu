import { promptAction } from '@core/testing/builders'
import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import type { Action } from '@core/actions/action'
import { API, WEB, agentWithoutTerminal, agents } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import EditDialog from './EditDialog.vue'

const editing = (action: Action | null) =>
  withWorkspace({ setup: () => void (useAppDialogs().actionEdit.value = { action }) })

const meta = preview.meta({
  component: EditDialog,
  decorators: [withWorkspace({ repos: [WEB, API], setup: () => void agentsPreference.set([agents[0]!]) })],
  parameters: { layout: 'fullscreen' },
})

export const AddingPrompt = meta.story({ decorators: [editing(null)] })

export const AddingCommand = meta.story({
  decorators: [editing(null)],
  play: async () => {
    // The dialog opens outside the story's own element.
    await userEvent.click(await within(document.body).findByRole('radio', { name: 'Command' }))
  },
})

export const EditingWithSeveralAgents = meta.story({
  decorators: [
    withWorkspace({ setup: () => void agentsPreference.set(agents) }),
    editing(promptAction({ agentId: agents[1]!.id })),
  ],
})

/** It reads the PR in a folder of its own, so there's nothing to check out. */
export const BackgroundPrompt = meta.story({
  decorators: [
    editing(
      promptAction({ name: 'Review', prompt: 'Review this PR', takesItems: false, mode: 'background', repos: [WEB] }),
    ),
  ],
})

/** A long prompt scrolls in its field, and a long agent name is cut off. */
export const LongTexts = meta.story({
  decorators: [
    withWorkspace({
      setup: () =>
        void agentsPreference.set([
          agents[0]!,
          {
            ...agents[1]!,
            id: 'long',
            name: 'Claude Code with the settings for the monorepo, its generated clients and the docs',
          },
        ]),
    }),
    editing(
      promptAction({
        name: 'Address the comments and update the generated clients, the docs and the changelog',
        prompt: Array(12)
          .fill('Look at each comment and check whether it holds. Fix what does, and say what you left and why.')
          .join('\n'),
        agentId: 'long',
        repos: [WEB, API, 'acme/a-repo-with-a-really-long-name-nobody-shortened'],
      }),
    ),
  ],
})

/** It can be saved, and says why it won't run. */
export const AgentWithoutTerminal = meta.story({
  decorators: [
    withWorkspace({ setup: () => void agentsPreference.set([agentWithoutTerminal]) }),
    editing(promptAction()),
  ],
})

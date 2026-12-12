import preview from '../../../.storybook/preview'
import { API, WEB, agents } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference, questionAgentPreference, reviewTypesPreference } from '~/composables/preferences/settings'
import { REVIEW_TYPE_PRESETS } from '~/lib/reviewTypePresets'
import { useAppDialogs } from '~/composables/useAppDialogs'
import Dialog from './Dialog.vue'

const meta = preview.meta({
  component: Dialog,
  args: { open: true },
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      setup: () => void (useAppDialogs().settingsPane.value = 'agents'),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story()

export const WithPresets = meta.story({
  decorators: [
    withWorkspace({
      setup: () => {
        void agentsPreference.set(agents)
        void questionAgentPreference.set(agents[1]!.id)
        void reviewTypesPreference.set(
          REVIEW_TYPE_PRESETS.map((preset, index) => ({
            id: `review-type-${index}`,
            agentId: agents.find(agent => agent.name === preset.agentName)?.id ?? null,
            ...preset.type,
          })),
        )
      },
    }),
  ],
})

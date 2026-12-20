import preview from '../../../.storybook/preview'
import { API, WEB, inspectionActions } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, inspectionPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import Dialog from './Dialog.vue'

const { behavior, problems, check, skeptic } = inspectionActions

const meta = preview.meta({
  component: Dialog,
  args: { open: true },
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      setup: () => {
        useAppDialogs().settingsPane.value = 'inspection'
        void actionsPreference.set([behavior, problems, check, skeptic])
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Defaults = meta.story({
  decorators: [
    withWorkspace({
      setup: () => void inspectionPreference.set({ steps: [behavior.id, problems.id], checkActionId: check.id }),
    }),
  ],
})

export const NoSteps = meta.story({
  decorators: [
    withWorkspace({ setup: () => void inspectionPreference.set({ steps: [], checkActionId: check.id }) }),
  ],
})

export const CustomCheck = meta.story({
  decorators: [
    withWorkspace({
      setup: () => void inspectionPreference.set({ steps: [behavior.id, problems.id], checkActionId: skeptic.id }),
    }),
  ],
})

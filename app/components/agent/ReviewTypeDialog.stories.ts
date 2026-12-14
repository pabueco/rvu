import preview from '../../../.storybook/preview'
import type { ReviewType } from '@core/agents/reviewType'
import { agents, reviewTypes } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import ReviewTypeDialog from './ReviewTypeDialog.vue'

const editing = (type: ReviewType | null) =>
  withWorkspace({
    setup: () => {
      void agentsPreference.set(agents)
      useAppDialogs().reviewTypeEdit.value = { type }
    },
  })

const meta = preview.meta({
  component: ReviewTypeDialog,
  parameters: { layout: 'fullscreen' },
})

export const NewReviewType = meta.story({ decorators: [editing(null)] })
export const EditingReviewType = meta.story({ decorators: [editing(reviewTypes[0]!)] })
export const BreakdownOnly = meta.story({
  decorators: [editing(reviewTypes.find(type => type.name === 'High level')!)],
})

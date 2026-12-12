import preview from '../../../.storybook/preview'
import type { ReviewType } from '@core/agents/reviewType'
import { agents } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import { REVIEW_TYPE_PRESETS } from '~/lib/reviewTypePresets'
import ReviewTypeDialog from './ReviewTypeDialog.vue'

const thorough = REVIEW_TYPE_PRESETS[0]!
const thoroughType: ReviewType = {
  id: 'review-type-0',
  agentId: agents.find(agent => agent.name === thorough.agentName)!.id,
  ...thorough.type,
}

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
export const EditingReviewType = meta.story({ decorators: [editing(thoroughType)] })

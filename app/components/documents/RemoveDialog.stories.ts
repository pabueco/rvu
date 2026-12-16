import preview from '../../../.storybook/preview'
import { documents, planComments, rateLimitPlan } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
import { useCommentWriting } from '~/composables/useCommentWriting'
import DocumentsRemoveDialog from './RemoveDialog.vue'

const meta = preview.meta({ component: DocumentsRemoveDialog })

export const RemoveWithUnsent = meta.story({
  decorators: [
    withWorkspace({
      documents,
      documentComments: [planComments.unsent, planComments.onParagraphs],
      setup: () => {
        useAppDialogs().removeDocumentId.value = 'doc-rate-limit'
      },
    }),
  ],
})

export const RemoveWhileWriting = meta.story({
  decorators: [
    withWorkspace({
      documents,
      documentComments: [planComments.unsent],
      setup: () => {
        const { startDraft, updateDraft } = useCommentWriting()
        startDraft('doc-rate-limit', planComments.onStep.places[0]!, rateLimitPlan)
        updateDraft('doc-rate-limit', 'Is this still needed?')
        useAppDialogs().removeDocumentId.value = 'doc-rate-limit'
      },
    }),
  ],
})

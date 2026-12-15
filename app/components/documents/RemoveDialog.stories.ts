import preview from '../../../.storybook/preview'
import { documents, planComments } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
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

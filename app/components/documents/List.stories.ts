import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  documents,
  longDocument,
  minutesAgo,
  planComments,
  revisedComments,
  revisedPlanSeed,
  temporaryDocument,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useDocuments } from '~/composables/useDocuments'
import DocumentsList from './List.vue'

const meta = preview.meta({
  component: DocumentsList,
  decorators: [inFrame('w-[380px] h-[600px]')],
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story({})

/** The one opened from a terminal is only in History. */
export const ThreeDocuments = meta.story({
  decorators: [withWorkspace({ documents: [...documents, temporaryDocument] })],
})

/** Every file opened, the temporary one too, last opened first. */
export const History = meta.story({
  decorators: [
    withWorkspace({
      documents: [...documents, temporaryDocument],
      setup: () => (useDocuments().view.value = 'history'),
    }),
  ],
})

/** One with unsent comments, one sent for a round, and one without any. */
export const WithComments = meta.story({
  decorators: [
    withWorkspace({
      documents: documents.map(doc =>
        doc.id === 'doc-onboarding' ? { ...doc, lastRound: { round: 1, copiedAt: minutesAgo(50) } } : doc,
      ),
      documentComments: [
        planComments.unsent,
        planComments.onParagraphs,
        { ...planComments.onTwoPlaces, documentId: 'doc-onboarding' },
      ],
    }),
  ],
})

/** One whose comments have to be checked, and one that changed elsewhere, before the two others. */
export const ChangedSinceYouSent = meta.story({
  decorators: [
    withWorkspace({
      documents: [
        ...revisedPlanSeed.documents,
        { ...longDocument, lastRound: { round: 1, copiedAt: minutesAgo(50) }, unread: true },
      ],
      documentTexts: revisedPlanSeed.documentTexts,
      documentComments: [revisedComments.unsent, revisedComments.onTwoPlaces],
    }),
  ],
})

/** Open offers the file picker, or a path to type or paste. */
export const OpenMenu = meta.story({
  decorators: [withWorkspace({ documents })],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open' }))
  },
})
